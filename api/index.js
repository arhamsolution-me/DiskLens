let appPromise;

async function loadApp() {
  if (!appPromise) {
    appPromise = import('../Backend/dist/index.js').then((m) => m.default);
  }
  return appPromise;
}

export default async function handler(req, res) {
  try {
    const app = await loadApp();
    return app(req, res);
  } catch (err) {
    appPromise = undefined;
    console.error('API_BOOTSTRAP_ERROR', err?.code || err?.name, err?.message);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        error: {
          code: 'BOOTSTRAP_ERROR',
          message: err?.code === 'ERR_MODULE_NOT_FOUND'
            ? `Missing module: ${err.message}`
            : err?.message || 'Server initialization failed',
        },
      }),
    );
  }
}
