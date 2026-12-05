export const dynamic = "force-static";

export function GET() {
  // A new build creates a new script even when the worker implementation is the same.
  const version = crypto.randomUUID();
  return new Response(
    `const FLOWDAY_BUILD = "${version}";\nimportScripts("/pwa/worker.js");\n`,
    { headers: { "Content-Type": "text/javascript; charset=utf-8" } },
  );
}
