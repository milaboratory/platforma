import { Pl } from "@milaboratories/pl-middle-layer";
import { tplTest } from "@platforma-sdk/test";
import * as env from "../../env";

const unarchiveCases: TestInput[] = [
  {
    name: "all files",
    filesToUnpack: [],
    expectedValue: "42",
  },
  {
    name: "single file",
    filesToUnpack: ["statement.txt"],
    expectedValue: "statement.txt content\n",
  },
];

tplTest.concurrent.for(unarchiveCases)(
  "archive extract test: $name",
  async ({ filesToUnpack, expectedValue }, { helper, expect, driverKit, signal: testCancel }) => {
    const importHandle = async (driverKit) => {
      const storages = await driverKit.lsDriver.getStorageList();
      const library = env.findLibraryStorage(storages);
      if (library === undefined) throw new Error(`Library '${env.libraryStorage}' not found`);
      const files = await driverKit.lsDriver.listFiles(library!.handle, "");
      const ourFile = files.entries.find((f) => f.name == "archive.zip");
      if (ourFile === undefined) throw new Error("Test archive not found in the library");
      if (ourFile.type !== "file")
        throw new Error(`Import target must be a file, not '${ourFile.type}'`);
      return ourFile.handle;
    };

    const archiveHandle = await importHandle(driverKit);

    const result = await helper.renderTemplate(
      false,
      "exec.wd.unarchive",
      ["fileContent"],
      (tx) => ({
        importHandle: tx.createValue(Pl.JsonObject, JSON.stringify(archiveHandle)),
        filesToUnpack: tx.createValue(Pl.JsonObject, JSON.stringify(filesToUnpack)),
      }),
    );

    const fileContentFuture = result.computeOutput("fileContent", (a) => a?.getData().toString());
    const fileContent = await fileContentFuture.awaitStableValue(testCancel);

    expect(fileContent).toEqual(expectedValue);
  },
);
