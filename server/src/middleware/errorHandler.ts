import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';

export class HttpError extends Error {
  status: number;
  details?: unknown;
  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({
      error: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'Validation failed',
      details: err.errors.map((e) => ({ path: e.path.join('.'), message: e.message })),
    });
    return;
  }
  const pgErr = err as { code?: string; message?: string; detail?: string };
  if (pgErr?.code === '23505') {
    res.status(409).json({ error: 'Duplicate record already exists', detail: pgErr.detail });
    return;
  }
  if (pgErr?.code === '23503') {
    res.status(400).json({ error: 'Referenced record does not exist or is in use' });
    return;
  }
  if (pgErr?.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ error: 'Uploaded file exceeds the maximum allowed size' });
    return;
  }
  if (pgErr?.message && pgErr.message.includes('Unsupported file type')) {
    res.status(400).json({ error: pgErr.message });
    return;
  }
  console.error('[Error]', err);
  res.status(500).json({ error: 'Internal server error' });
}

export function asyncHandler<T extends Request = Request>(
  fn: (req: T, res: Response, next: NextFunction) => Promise<unknown>
) {
  return (req: T, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
