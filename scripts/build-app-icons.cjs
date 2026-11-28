// Render the existing vector mark deterministically through a local Chromium
// DevTools endpoint. No generated artwork, bitmap resampling or new dependency.
// Usage: node scripts/build-app-icons.cjs [DevTools port, default 9223]
const fs = require('node:fs');
const path = require('node:path');

async function main() {
  const root = path.resolve(__dirname, '..');
  const port = Number(process.argv[2] ?? 9223);
  const endpoint = `http://127.0.0.1:${port}`;
  const page = await (await fetch(`${endpoint}/json/new?about:blank`, { method: 'PUT' })).json();
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let id = 0;
  const pending = new Map();
  socket.addEventListener('message', ({ data }) => {
    const response = JSON.parse(data);
    if (!response.id) return;
    const request = pending.get(response.id);
    pending.delete(response.id);
    if (response.error) request.reject(response.error);
    else request.resolve(response.result);
  });
  const send = (method, params) => new Promise((resolve, reject) => {
    const requestId = ++id;
    pending.set(requestId, { resolve, reject });
    socket.send(JSON.stringify({ id: requestId, method, params }));
  });
  try {
    const mark = fs.readFileSync(path.join(root, 'assets/brand/launcher-mark.svg'), 'utf8');
    const shape = mark.slice(mark.indexOf('<g '), mark.lastIndexOf('</svg>'));
    const side = 1024;
    // Keep the optically shifted silhouette inside Android's circular safe zone
    // (66/108 of the layer), including its lower rounded corners.
    const foregroundSide = 528 / 24.5 * 35;
    const inset = (side - foregroundSide) / 2;
    const variants = [
      ['icon.png', `<rect width="1024" height="1024" fill="#C6FF34"/><g transform="scale(${side / 35})">${shape}</g>`],
      ['android-icon-foreground.png', `<g transform="translate(${inset} ${inset}) scale(${foregroundSide / 35})">${shape}</g>`],
      ['android-icon-monochrome.png', `<g transform="translate(${inset} ${inset}) scale(${foregroundSide / 35})">${shape}</g>`],
    ];
    for (const [name, content] of variants) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">${content}</svg>`;
      const result = await send('Runtime.evaluate', {
        expression: `(async () => {
          const image = new Image();
          image.src = 'data:image/svg+xml;base64,' + ${JSON.stringify(Buffer.from(svg).toString('base64'))};
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 1024;
          canvas.getContext('2d').drawImage(image, 0, 0);
          return canvas.toDataURL('image/png').split(',')[1];
        })()`,
        awaitPromise: true,
        returnByValue: true,
      });
      if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
      fs.writeFileSync(path.join(root, 'assets/images', name), Buffer.from(result.result.value, 'base64'));
      console.log(`Rendered ${name}`);
    }
  } finally {
    socket.close();
    await fetch(`${endpoint}/json/close/${page.id}`);
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
