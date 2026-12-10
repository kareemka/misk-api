import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { QueryFailedError } from 'typeorm';

/**
 * Every error leaves the API in one shape:
 * `{ statusCode, message, errors?, path, timestamp }`.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'حدث خطأ غير متوقع، حاولي مرة ثانية';
    let errors: string[] | undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else {
        const raw = (body as { message?: string | string[] }).message;
        if (Array.isArray(raw)) {
          errors = raw;
          message = 'البيانات المدخلة غير صحيحة';
        } else if (raw) {
          message = raw;
        }
      }
    } else if (exception instanceof QueryFailedError) {
      const code = (exception as QueryFailedError & { code?: string }).code;
      if (code === '23505') {
        status = HttpStatus.CONFLICT;
        message = 'هذه البيانات مسجلة مسبقاً';
      } else {
        this.logger.error(exception.message, exception.stack);
        message = this.devDetail(message, exception.message);
      }
    } else {
      const err = exception as Error;
      this.logger.error(err?.message ?? String(exception), err?.stack);
      message = this.devDetail(message, err?.message ?? String(exception));
    }

    response.status(status).json({
      statusCode: status,
      message,
      ...(errors ? { errors } : {}),
      path: request.url,
      timestamp: new Date().toISOString(),
    });
  }

  /** Outside production the real cause is added to the message to ease debugging. */
  private devDetail(message: string, detail: string): string {
    return process.env.NODE_ENV === 'production' ? message : `${message} [${detail.slice(0, 200)}]`;
  }
}
