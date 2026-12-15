import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { InstanceCheck } from "../instance_check";
import { errorText, failed, passed, skipped } from "../check_result";

const execFileAsync = promisify(execFile);

/** kubectlTimeoutMs is the limit of one kubectl call. */
const kubectlTimeoutMs = 30_000;

/** backendLabelSelector selects the Deployment of the backend that the Helm chart makes. */
const backendLabelSelector = "app.kubernetes.io/name=platforma-backend";

/** gpuResourceName is the GPU resource of the cluster queues. */
const gpuResourceName = "nvidia.com/gpu";

/** ClusterAccess is one resource the service account of the backend needs, with its verbs. These are
 * the rules of the Role of the Helm chart (rbac.yaml). */
interface ClusterAccess {
  resource: string;
  verbs: string[];
  /** clusterScoped resources are checked without a namespace. */
  clusterScoped?: boolean;
}

/** backendClusterAccess returns the access the runner of the backend needs in its namespace. */
function backendClusterAccess(): ClusterAccess[] {
  return [
    {
      resource: "appwrappers.workload.codeflare.dev",
      verbs: ["create", "delete", "get", "list", "watch", "patch"],
    },
    { resource: "workloads.kueue.x-k8s.io", verbs: ["get", "list", "watch"] },
    { resource: "localqueues.kueue.x-k8s.io", verbs: ["get", "list"] },
    { resource: "jobs.batch", verbs: ["create", "delete", "get", "list", "watch", "patch"] },
    { resource: "pods", verbs: ["get", "list", "watch", "patch"] },
    { resource: "pods/log", verbs: ["get"] },
    { resource: "events", verbs: ["get", "list", "watch"] },
    { resource: "configmaps", verbs: ["get", "list"] },
    { resource: "secrets", verbs: ["get"] },
  ];
}

/** clusterQueueAccess is the access the queue statistics need (--k8s-kueue-cluster-queue). */
const clusterQueueAccess: ClusterAccess = {
  resource: "clusterqueues.kueue.x-k8s.io",
  verbs: ["get", "list", "watch"],
  clusterScoped: true,
};

/** BackendDeployment is what verify reads of the Deployment of the backend. */
interface BackendDeployment {
  namespace: string;
  release: string;
  serviceAccount: string;
  args: string[];
}

/**
 * runnerClusterCheck (INS-CMP-01): the settings of the runner agree with its cluster. With --kubeconfig,
 * verify reads the cluster as the operator: the Deployment of the backend and its runner settings, the
 * Kueue and AppWrapper APIs, the access of the service account of the backend, the quota of the cluster
 * queues against the largest job, and the CronJob that cleans up AppWrappers.
 */
export const runnerClusterCheck: InstanceCheck = {
  id: "INS-CMP-01",
  needs: "nothing",
  retryOnFail: false,
  async run(ctx) {
    const kubeconfig = ctx.options.kubeconfig;
    if (kubeconfig === undefined) {
      return skipped("no access to the cluster: run verify with --kubeconfig");
    }
    const kubectl = (args: string[]) => runKubectl(kubeconfig, args);

    let deployment: BackendDeployment;
    try {
      deployment = await findBackendDeployment(kubectl, ctx.options.namespace);
    } catch (e: unknown) {
      return failed(
        `cannot find the backend in the cluster: ${errorText(e)}`,
        "check the kubeconfig, and give --namespace when the cluster has more than one backend",
      );
    }

    const problems: string[] = [];
    try {
      problems.push(...(await missingApis(kubectl)));
      const queues = argValues(deployment.args, "--k8s-kueue-cluster-queue");
      const access = backendClusterAccess();
      if (queues.length > 0) access.push(clusterQueueAccess);
      problems.push(...(await missingAccess(kubectl, deployment, access)));
      if (queues.length > 0)
        problems.push(...(await quotaProblems(kubectl, deployment.args, queues)));
      problems.push(...(await cleanupProblems(kubectl, deployment)));
    } catch (e: unknown) {
      return failed(
        `cannot read the cluster: ${errorText(e)}`,
        "check the rights of the kubeconfig",
      );
    }

    if (problems.length > 0) {
      return failed(
        problems.join("; "),
        "align the Helm values of the backend with the cluster, or grant the rights",
      );
    }
    return passed(
      `the backend in ${deployment.namespace} has the APIs, the access and the quota it needs`,
    );
  },
};

/** runKubectl runs kubectl with the kubeconfig and returns its output. */
async function runKubectl(kubeconfig: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("kubectl", ["--kubeconfig", kubeconfig, ...args], {
    timeout: kubectlTimeoutMs,
    maxBuffer: 16 * 1024 * 1024,
  });
  return stdout;
}

/** findBackendDeployment finds the one Deployment of the backend, in namespace when it is given. */
async function findBackendDeployment(
  kubectl: (args: string[]) => Promise<string>,
  namespace: string | undefined,
): Promise<BackendDeployment> {
  const scope = namespace === undefined ? ["--all-namespaces"] : ["--namespace", namespace];
  const list = JSON.parse(
    await kubectl(["get", "deployments", ...scope, "-l", backendLabelSelector, "-o", "json"]),
  ) as { items: KubeDeployment[] };
  if (list.items.length !== 1) {
    throw new Error(`${list.items.length} backend Deployments found, not one`);
  }
  const item = list.items[0];
  const container = item.spec.template.spec.containers[0];
  return {
    namespace: item.metadata.namespace,
    release: item.metadata.labels?.["app.kubernetes.io/instance"] ?? "",
    serviceAccount: item.spec.template.spec.serviceAccountName ?? "default",
    args: [...(container?.command ?? []), ...(container?.args ?? [])],
  };
}

interface KubeDeployment {
  metadata: { namespace: string; labels?: Record<string, string> };
  spec: {
    template: {
      spec: {
        serviceAccountName?: string;
        containers: { command?: string[]; args?: string[] }[];
      };
    };
  };
}

/** missingApis names the Kueue and AppWrapper APIs the cluster does not serve. */
async function missingApis(kubectl: (args: string[]) => Promise<string>): Promise<string[]> {
  const served = new Set(
    (await kubectl(["api-resources", "-o", "name"])).split("\n").map((line) => line.trim()),
  );
  return [
    "appwrappers.workload.codeflare.dev",
    "workloads.kueue.x-k8s.io",
    "localqueues.kueue.x-k8s.io",
  ]
    .filter((resource) => !served.has(resource))
    .map((resource) => `the cluster does not serve ${resource}`);
}

/** missingAccess names the verbs the service account of the backend may not use. */
async function missingAccess(
  kubectl: (args: string[]) => Promise<string>,
  deployment: BackendDeployment,
  access: ClusterAccess[],
): Promise<string[]> {
  const subject = `system:serviceaccount:${deployment.namespace}:${deployment.serviceAccount}`;
  const problems: string[] = [];
  for (const entry of access) {
    const denied: string[] = [];
    for (const verb of entry.verbs) {
      const scope = entry.clusterScoped ? [] : ["--namespace", deployment.namespace];
      const allowed = await kubectl([
        "auth",
        "can-i",
        verb,
        entry.resource,
        "--as",
        subject,
        ...scope,
      ])
        .then((out) => out.trim() === "yes")
        .catch((e: unknown) => {
          // kubectl auth can-i exits 1 with "no" when the answer is no.
          const out = (e as { stdout?: string }).stdout?.trim();
          if (out === "no") return false;
          throw e;
        });
      if (!allowed) denied.push(verb);
    }
    if (denied.length > 0) {
      problems.push(`the backend may not ${denied.join(", ")} ${entry.resource}`);
    }
  }
  return problems;
}

/** quotaProblems compares the largest job of the runner settings with the quota of the cluster queues. */
async function quotaProblems(
  kubectl: (args: string[]) => Promise<string>,
  args: string[],
  queues: string[],
): Promise<string[]> {
  const quota = new Map<string, number>();
  for (const queue of queues) {
    const clusterQueue = JSON.parse(
      await kubectl(["get", "clusterqueues.kueue.x-k8s.io", queue, "-o", "json"]),
    ) as KubeClusterQueue;
    for (const group of clusterQueue.spec.resourceGroups ?? []) {
      for (const flavor of group.flavors ?? []) {
        for (const resource of flavor.resources ?? []) {
          const value = parseQuantity(resource.nominalQuota);
          quota.set(resource.name, (quota.get(resource.name) ?? 0) + value);
        }
      }
    }
  }

  const problems: string[] = [];
  const compare = (flag: string, resource: string, unit: string) => {
    const request = argValues(args, flag)[0];
    if (request === undefined) return;
    const asked = parseQuantity(request);
    const total = quota.get(resource) ?? 0;
    if (asked > total) {
      problems.push(
        `${flag} asks ${request} ${unit}, the cluster queues have ${formatQuantity(total)}`,
      );
    }
  };
  compare("--runner-max-cpu-request", "cpu", "CPU");
  compare("--runner-max-memory-request", "memory", "memory");
  if (argValues(args, "--runner-gpu-available")[0] === "enabled") {
    if ((quota.get(gpuResourceName) ?? 0) === 0) {
      problems.push("GPU jobs are on, but the cluster queues have no GPU quota");
    }
    compare("--k8s-gpu-max-cpu-request", "cpu", "CPU");
    compare("--k8s-gpu-max-memory-request", "memory", "memory");
  }
  return problems;
}

interface KubeClusterQueue {
  spec: {
    resourceGroups?: {
      flavors?: { resources?: { name: string; nominalQuota: string | number }[] }[];
    }[];
  };
}

/** cleanupProblems checks the CronJob of the Helm chart that removes the AppWrappers of ended jobs. */
async function cleanupProblems(
  kubectl: (args: string[]) => Promise<string>,
  deployment: BackendDeployment,
): Promise<string[]> {
  const list = JSON.parse(
    await kubectl([
      "get",
      "cronjobs",
      "--namespace",
      deployment.namespace,
      "-l",
      `app.kubernetes.io/instance=${deployment.release}`,
      "-o",
      "json",
    ]),
  ) as { items: { metadata: { name: string }; spec: { suspend?: boolean } }[] };
  const cleanup = list.items.find((item) => item.metadata.name.endsWith("-cleanup-appwrappers"));
  if (cleanup === undefined) return ["the CronJob that cleans up AppWrappers is missing"];
  if (cleanup.spec.suspend === true) return [`the CronJob ${cleanup.metadata.name} is suspended`];
  return [];
}

/** argValues returns the values of a flag of the form --flag=value or --flag value. */
export function argValues(args: string[], flag: string): string[] {
  const values: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith(`${flag}=`)) values.push(arg.slice(flag.length + 1));
    else if (arg === flag && i + 1 < args.length) values.push(args[++i]);
  }
  return values;
}

/** quantitySuffixes are the Kubernetes quantity suffixes and their factors. */
const quantitySuffixes: [string, number][] = [
  ["Ki", 1024],
  ["Mi", 1024 ** 2],
  ["Gi", 1024 ** 3],
  ["Ti", 1024 ** 4],
  ["Pi", 1024 ** 5],
  ["m", 1e-3],
  ["k", 1e3],
  ["M", 1e6],
  ["G", 1e9],
  ["T", 1e12],
  ["P", 1e15],
];

/** parseQuantity reads a Kubernetes quantity: CPU in cores ("500m" is 0.5), memory in bytes. */
export function parseQuantity(quantity: string | number): number {
  if (typeof quantity === "number") return quantity;
  const text = quantity.trim();
  for (const [suffix, factor] of quantitySuffixes) {
    if (text.endsWith(suffix)) return Number(text.slice(0, -suffix.length)) * factor;
  }
  const value = Number(text);
  if (Number.isNaN(value)) throw new Error(`cannot read the quantity ${quantity}`);
  return value;
}

function formatQuantity(value: number): string {
  return value >= 1024 ** 3 ? `${(value / 1024 ** 3).toFixed(1)}Gi` : String(value);
}
