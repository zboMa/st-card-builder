import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { isIPv4 } from 'node:net';

const loopback = 'http://127.0.0.1:8787';

function wslTarget() {
  try {
    const text = execFileSync('wsl', ['-e', 'hostname', '-I'], {
      encoding: 'utf8',
      stdio: ['ignore','pipe','pipe'],
      timeout: 20000,
      windowsHide: true,
    });
    const ip = text.replace(/\0/g, '').trim().split(/\s+/)[0];
    if (isIPv4(ip)) return 'http://' + ip + ':8787';
  } catch {
    // WSL is optional.
  }
  return loopback;
}

async function hasLocalApi() {
  try {
    const response = await fetch(loopback + '/api/health', {
      signal: AbortSignal.timeout(1500), redirect: 'error',
    });
    // A 503 may still be our API with its database offline.
    return (await response.json()).service === 'st-card-builder-server';
  } catch {
    return false;
  }
}

export async function devApiProxyTarget({
  override = process.env.DEV_API_PROXY, platform = process.platform,
  local = hasLocalApi, wsl = wslTarget,
} = {}) {
  if (override) return override;
  if (platform !== 'win32' || await local()) return loopback;
  return wsl();
}

// esbuild can fail to enumerate a Windows drive root even when the package
// files are readable. Let Node resolve only relative dependency scripts.
// Bare imports and assets stay on Vite's normal resolver.
export const windowsDependencyResolver = {
  name: 'windows-relative-dependencies',
  setup(build) {
    build.onResolve({ filter: /^\.\.?\//, namespace: 'file' }, ({ importer, path }) => {
      if (!/[\\/]node_modules[\\/]/.test(importer)) return;
      if (/\.[^./]+$/.test(path) && !/\.[cm]?js$/.test(path)) return;
      try {
        const file = createRequire(importer).resolve(path);
        if (/\.[cm]?js$/.test(file)) return { path: file };
      } catch (error) {
        if (error.code !== 'MODULE_NOT_FOUND') throw error;
      }
    });
  },
};
