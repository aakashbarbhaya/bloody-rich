import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';

const root = new URL('../dist/playground/', import.meta.url);
const types = { '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml', '.mjs': 'text/javascript', '.wasm': 'application/wasm' };

// Serves the page from / and from the sub-path GitHub Pages uses.
const server = createServer(async (request, response) => {
  const path = request.url.split('?')[0].replace(/^\/(bloody-rich-text\/)?/, '');
  const name = path || 'index.html';
  const type = types[extname(name)];
  if (type && /^[a-z]+\.[a-z]+$/.test(name)) {
    try {
      // Serve the full test fixture locally. The static build contains only the public page.
      const file = name === 'tools.html' ? new URL('./index.html', import.meta.url) : new URL(name, root);
      const bytes = await readFile(file);
      response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(bytes);
      return;
    } catch (error) {
      if (error.code !== 'ENOENT') console.error(error);
    }
  }
  response.writeHead(404).end('File not found. Run playground/build.sh first.');
});

export async function serve(port = 0) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return server;
}

if (process.argv[1] === import.meta.filename) {
  const { port } = (await serve(Number(process.env.PORT ?? 0))).address();
  console.log(`http://127.0.0.1:${port}/ and http://127.0.0.1:${port}/bloody-rich-text/`);
}
