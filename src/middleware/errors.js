import { ZodError } from 'zod';

export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

export function badRequest(message, code = 'BAD_REQUEST') {
  const err = new Error(message);
  err.status = 400;
  err.expose = true;
  err.code = code;
  return err;
}

export function notFoundError(message = 'Not found') {
  const err = new Error(message);
  err.status = 404;
  err.expose = true;
  err.code = 'NOT_FOUND';
  return err;
}

export function notFoundHandler(req, res) {
  res.status(404).json({
    error: { message: `No route for ${req.method} ${req.originalUrl}`, code: 'NOT_FOUND' },
  });
}

// eslint-disable-next-line no-unused-vars -- Express needs the 4-arg signature
export function errorHandler(err, req, res, _next) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: {
        message: 'Some fields are not filled in correctly.',
        code: 'VALIDATION_ERROR',
        fields: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
    });
  }

  const status = err.status || 500;
  // Never leak an internal failure's text to the browser, but always log it.
  const message = err.expose || status < 500 ? err.message : 'Something went wrong on the server.';

  if (status >= 500) console.error('[error]', err);
  else console.warn('[warn]', status, err.message);

  res.status(status).json({
    error: {
      message,
      code: err.code || 'INTERNAL_ERROR',
      ...(err.meta ? { meta: err.meta } : {}),
    },
  });
}
