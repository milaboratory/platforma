/* eslint-disable @typescript-eslint/no-unused-vars */
import { tplTest } from "@platforma-sdk/test";

tplTest.concurrent("pkg-loads-and-installs", async ({ helper, expect, signal: testCancel }) => {
  const result = await helper.renderTemplate(
    false,
    "exec.pkg.pkg-install",
    ["installed"],
    (tx) => ({}),
  );
  const installedOutput = result.computeOutput("installed", (a) => a?.getDataAsJson());

  const installed = await installedOutput.awaitStableValue(testCancel);

  expect(installed).toHaveProperty("origin");
  expect(installed).toHaveProperty("path");
});

tplTest.concurrent(
  "pkg-file-is-exported",
  async ({ helper, expect, driverKit, signal: testCancel }) => {
    const result = await helper.renderTemplate(
      false,
      "exec.pkg.pkg-file-export",
      ["pkgFileContent", "pkgFile"],
      (tx) => ({}),
    );

    // Wait for asset content
    const assetContentOutput = result.computeOutput("pkgFileContent", (a) => a?.getDataAsJson());
    const assetContent = await assetContentOutput.awaitStableValue(testCancel);

    // Wait for asset file and download it's data
    const assetFileOutput = result.computeOutput("pkgFile", (a, ctx) => {
      if (a === undefined) {
        return a;
      }

      return driverKit.blobDriver.getOnDemandBlob(a.persist(), ctx).handle;
    });

    const assetFile = await assetFileOutput.awaitStableValue(testCancel);

    const assetData = Buffer.from(await driverKit.blobDriver.getContent(assetFile!)).toString(
      "utf-8",
    );

    expect(assetContent).toContain("Hello");
    expect(assetData).toContain("Hello");
    expect(assetContent).toEqual(assetData);
  },
);
