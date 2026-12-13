#!/usr/bin/env node
/**
 * Non-blocking Node 22 Chrome DevTools Protocol (CDP) Visual & Functional Verifier.
 * Zero extra npm packages required (uses native Node 22 fetch + WebSocket).
 *
 * Captures:
 *   - 1440x900 Desktop Light (Top, Obsidian Evidence Console w/ expanded Inspect Evidence + Verify Digest, Bottom Sentinel/MCP)
 *   - 1440x900 Desktop Dark Mode
 *   - 390x844 Mobile Light (Top + Obsidian Console)
 * Asserts:
 *   - 0 console errors / 0 page exceptions
 *   - 0 horizontal overflow on desktop & mobile
 *   - 0 forbidden colors (#013330, #bbf249, #e5ffc3) in styles & computed DOM
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const TARGET_URL = process.env.TAILGUARD_URL || 'https://tailguard.fableim.lol';
const ROUND = process.argv[2] || 'round1';
const OUT_DIR = path.resolve(
  new URL('./screenshots', import.meta.url).pathname,
  ROUND
);
fs.mkdirSync(OUT_DIR, { recursive: true });

const FORBIDDEN_RGBS = [
  'rgb(1, 51, 48)',     // #013330
  'rgb(187, 242, 73)',  // #bbf249
  'rgb(229, 255, 195)', // #e5ffc3
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
  }

  async connect() {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      ws.addEventListener('open', resolve);
      ws.addEventListener('error', reject);
      ws.addEventListener('message', (ev) => {
        const msg = JSON.parse(String(ev.data));
        if (msg.id && this.pending.has(msg.id)) {
          const { res, rej } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) rej(new Error(`${msg.error.code}: ${msg.error.message}`));
          else res(msg.result);
        } else if (msg.method) {
          this.events.push(msg);
        }
      });
    });
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { res: resolve, rej: reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Eval exception: ${res.exceptionDetails.text || JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }

  async screenshot(filename) {
    const { data } = await this.send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
    });
    const outPath = path.join(OUT_DIR, filename);
    fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
    return outPath;
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
  }
}

async function waitForDevTools(port, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await res.json();
      const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (pageTarget) return pageTarget.webSocketDebuggerUrl;
    } catch {
      // retry
    }
    await sleep(250);
  }
  throw new Error('Timed out waiting for Chrome CDP DevTools endpoint');
}

async function runAuditChecks(cdp, label) {
  return cdp.evaluate(`(() => {
    const forbidden = ${JSON.stringify(FORBIDDEN_RGBS)};
    const docEl = document.documentElement;
    const overflowPx = Math.max(0, docEl.scrollWidth - window.innerWidth);
    const forbiddenHits = [];
    const els = document.querySelectorAll('*');
    for (const el of els) {
      const cs = getComputedStyle(el);
      for (const prop of ['backgroundColor', 'color', 'borderTopColor', 'fill', 'stroke']) {
        const val = cs[prop];
        if (val && forbidden.includes(val)) {
          forbiddenHits.push({ tag: el.tagName, prop, val });
        }
      }
    }
    return {
      label: ${JSON.stringify(label)},
      innerWidth: window.innerWidth,
      scrollWidth: docEl.scrollWidth,
      overflowPx,
      forbiddenCount: forbiddenHits.length,
      forbiddenHits: forbiddenHits.slice(0, 5),
      bodyTextLength: (document.body.innerText || '').trim().length,
      darkClass: docEl.classList.contains('dark'),
    };
  })()`);
}

async function main() {
  const port = 9220 + Math.floor(Math.random() * 500);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tailguard-cdp-'));
  const chrome = spawn(
    '/usr/bin/google-chrome',
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--disable-extensions',
      '--hide-scrollbars',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  let cdp = null;
  try {
    const wsUrl = await waitForDevTools(port);
    cdp = new CdpClient(wsUrl);
    await cdp.connect();

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 2,
      mobile: false,
    });

    await cdp.send('Page.navigate', { url: TARGET_URL });

    // Wait for live Pool Radar AND live Obsidian Audit Console to populate
    const readyDeadline = Date.now() + 30000;
    let ready = false;
    while (Date.now() < readyDeadline) {
      try {
        ready = await cdp.evaluate(`(() => {
          const txt = document.body ? (document.body.innerText || '') : '';
          return txt.includes('Inspect Evidence') && txt.includes('SHA-256 Evidence Digest') && txt.includes('Source:');
        })()`);
      } catch {
        ready = false;
      }
      if (ready) break;
      await sleep(500);
    }
    await sleep(900); // settle framer motion animations

    const results = [];

    // 1. Desktop 1440x900 Light - Top (Hero + Pool Radar)
    await cdp.evaluate("window.scrollTo({ top: 0, behavior: 'instant' })");
    await sleep(350);
    results.push(await runAuditChecks(cdp, 'desktop-1440-top'));
    await cdp.screenshot('desktop-1440-top.png');

    // 2. Desktop 1440x900 Light - Obsidian Console + click Verify Digest + expand first Inspect Evidence
    await cdp.evaluate(`(() => {
      const el = document.getElementById('console');
      if (el) {
        const y = el.getBoundingClientRect().top + window.scrollY - 76;
        window.scrollTo({ top: y, behavior: 'instant' });
      }
      const buttons = Array.from(document.querySelectorAll('button'));
      const verifyBtn = buttons.find((b) => b.innerText.includes('Verify Digest'));
      if (verifyBtn) verifyBtn.click();
      const inspectBtn = buttons.find((b) => b.innerText.includes('Inspect Evidence'));
      if (inspectBtn) inspectBtn.click();
    })()`);
    await sleep(1000);
    results.push(await runAuditChecks(cdp, 'desktop-1440-console'));
    await cdp.screenshot('desktop-1440-console.png');

    // 3. Desktop 1440x900 Light - Pastel Bento + Sentinel & MCP section + run a live MCP scan tool
    await cdp.evaluate(`(() => {
      const el = document.getElementById('sentinel');
      if (el) {
        const y = el.getBoundingClientRect().top + window.scrollY - 260;
        window.scrollTo({ top: y, behavior: 'instant' });
      }
      const buttons = Array.from(document.querySelectorAll('button'));
      const runMcpBtn = buttons.find((b) => b.innerText.includes('Run tailguard_scan_longtail_pools'));
      if (runMcpBtn) runMcpBtn.click();
    })()`);
    await sleep(1600);
    results.push(await runAuditChecks(cdp, 'desktop-1440-bottom'));
    await cdp.screenshot('desktop-1440-bottom.png');

    // 4. Desktop 1440x900 Dark Mode (top)
    await cdp.evaluate(`(() => {
      window.scrollTo({ top: 0, behavior: 'instant' });
      const toggle = document.querySelector('button[aria-label="Toggle color theme"]');
      if (toggle) toggle.click();
    })()`);
    await sleep(450);
    results.push(await runAuditChecks(cdp, 'desktop-1440-dark'));
    await cdp.screenshot('desktop-1440-dark.png');

    // Toggle back to Light mode for mobile captures
    await cdp.evaluate(`(() => {
      const toggle = document.querySelector('button[aria-label="Toggle color theme"]');
      if (toggle) toggle.click();
    })()`);
    await sleep(250);

    // 5. Mobile 390x844 - Top
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await cdp.evaluate("window.scrollTo({ top: 0, behavior: 'instant' })");
    await sleep(450);
    results.push(await runAuditChecks(cdp, 'mobile-390-top'));
    await cdp.screenshot('mobile-390-top.png');

    // 6. Mobile 390x844 - Obsidian Console
    await cdp.evaluate(`(() => {
      const el = document.getElementById('console');
      if (el) {
        const y = el.getBoundingClientRect().top + window.scrollY - 76;
        window.scrollTo({ top: y, behavior: 'instant' });
      }
    })()`);
    await sleep(450);
    results.push(await runAuditChecks(cdp, 'mobile-390-console'));
    await cdp.screenshot('mobile-390-console.png');

    const consoleErrors = cdp.events
      .filter((e) => e.method === 'Runtime.consoleAPICalled' && e.params?.type === 'error')
      .map((e) => e.params.args?.map((a) => a.value || a.description).join(' '));
    const pageExceptions = cdp.events
      .filter((e) => e.method === 'Runtime.exceptionThrown')
      .map((e) => e.params?.exceptionDetails?.text || 'exception');
    const apiFailures = cdp.events
      .filter(
        (e) =>
          e.method === 'Network.responseReceived' &&
          e.params?.response?.url?.includes('/api/') &&
          e.params?.response?.status >= 400
      )
      .map((e) => `${e.params.response.status} ${e.params.response.url}`);

    const summary = {
      url: TARGET_URL,
      round: ROUND,
      ready,
      outDir: OUT_DIR,
      consoleErrorCount: consoleErrors.length,
      consoleErrors,
      pageExceptionCount: pageExceptions.length,
      pageExceptions,
      apiFailureCount: apiFailures.length,
      apiFailures,
      checks: results,
    };

    console.log(JSON.stringify(summary, null, 2));

    const anyOverflow = results.some((r) => r.overflowPx > 0);
    const anyForbidden = results.some((r) => r.forbiddenCount > 0);
    if (!ready || consoleErrors.length > 0 || pageExceptions.length > 0 || apiFailures.length > 0 || anyOverflow || anyForbidden) {
      process.exitCode = 1;
    }
  } finally {
    cdp?.close();
    chrome.kill('SIGKILL');
    await sleep(300);
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup race
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
