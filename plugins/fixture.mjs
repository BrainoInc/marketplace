import { readFile } from "node:fs/promises";

// Loads a plugin's built component (transpiled to ./target/conformance by CI)
// behind a simulated Braino host, so a contract test sees exactly what the
// plugin would send and return without reaching any real service.
export async function loadPlugin(testUrl, host) {
  const conformance = new URL("./target/conformance/", testUrl);
  const { instantiate } = await import(new URL("plugin.js", conformance));
  const component = await instantiate(
    async (file) => WebAssembly.compile(await readFile(new URL(file, conformance))),
    { "braino:plugin/host": host },
  );
  return (capability, input) =>
    JSON.parse(component.handler.invoke(capability, JSON.stringify(input)));
}

export const json = (body, status = 200) => ({
  status,
  headers: [],
  body: new TextEncoder().encode(JSON.stringify(body)),
});

export const sent = (request) => ({
  method: request.method,
  url: request.url,
  headers: new Headers(request.headers),
  body: request.body.length ? JSON.parse(new TextDecoder().decode(request.body)) : undefined,
});

export const failsWith = (message) => (error) => error.payload === message;
