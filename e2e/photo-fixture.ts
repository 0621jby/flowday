import type { Locator, Page } from "@playwright/test";

export async function choosePhoto(
  page: Page,
  button: Locator,
  color = "#36795f",
) {
  const png = await page.evaluate((fill) => {
    const canvas = document.createElement("canvas");
    canvas.width = 2100;
    canvas.height = 1200;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, 2100, 1200);
    ctx.fillStyle = "#fcdd93";
    ctx.beginPath();
    ctx.arc(1050, 580, 385, 0, Math.PI * 2);
    ctx.fill();
    return canvas.toDataURL().split(",")[1];
  }, color);
  const chooser = page.waitForEvent("filechooser");
  await button.click();
  await (
    await chooser
  ).setFiles({
    name: "sample.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
}
