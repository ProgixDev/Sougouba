/**
 * Just enough of the Chrome DevTools Protocol to take the guides' screenshots:
 * open a page at a given size, run script in it, wait for it to show
 * something, and save what it shows. Node's own WebSocket; no dependencies.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);

export async function launchChrome({ port = 9231 } = {}) {
  const binary = CANDIDATES.find((path) => existsSync(path));
  if (!binary) throw new Error('Chrome not found: set CHROME_PATH.');
  const profile = mkdtempSync(join(tmpdir(), 'sougouba-docs-'));
  const proc = spawn(
    binary,
    [
      '--headless=new',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--hide-scrollbars',
      '--lang=fr-CA',
      // On a Mac, Chrome takes its language from the system's list, not from --lang: the time fields would read « 9:00 AM ».
      ...(process.platform === 'darwin' ? ['-AppleLanguages', '(fr-CA)'] : []),
    ],
    { stdio: 'ignore' }
  );
  const deadline = Date.now() + 20_000;
  for (;;) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break;
    } catch {}
    if (Date.now() > deadline) throw new Error('Chrome did not open its DevTools port.');
    await sleep(150);
  }
  return {
    async newPage() {
      const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
      return connect(target.webSocketDebuggerUrl);
    },
    close() {
      proc.kill('SIGKILL');
      try {
        rmSync(profile, { recursive: true, force: true });
      } catch {}
    },
  };
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  const pending = new Map();
  let nextId = 1;
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener('open', () => resolve(), { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    message.error ? waiter.reject(new Error(message.error.message)) : waiter.resolve(message.result);
  });

  async function send(method, params = {}) {
    await ready;
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async function evaluate(expression) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }

  return {
    send,
    evaluate,
    /** CSS pixels, drawn at twice the density so text stays sharp when the picture is scaled down. */
    async setViewport(width, height, scale = 2) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });
    },
    async goto(url) {
      await send('Page.enable');
      // A headless page never has the focus, so fields would never see focus or
      // blur — and a field that floats its label on blur would draw it over the text.
      await send('Emulation.setFocusEmulationEnabled', { enabled: true });
      await send('Page.navigate', { url });
    },
    /** Poll until `expression` is truthy in the page. */
    async waitFor(expression, { timeout = 60_000, label = expression } = {}) {
      const deadline = Date.now() + timeout;
      for (;;) {
        try {
          if (await evaluate(expression)) return;
        } catch {}
        if (Date.now() > deadline) throw new Error(`Timed out waiting for: ${label}`);
        await sleep(250);
      }
    },
    /** WebP of the viewport, or of `clip` (CSS pixels, page coordinates, inside the viewport). */
    async screenshot({ clip, quality = 86 } = {}) {
      const params = { format: 'webp', quality, captureBeyondViewport: false };
      if (clip) params.clip = { ...clip, scale: 1 };
      const { data } = await send('Page.captureScreenshot', params);
      return Buffer.from(data, 'base64');
    },
  };
}
