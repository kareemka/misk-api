import { ClassSerializerInterceptor, Logger, ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory, Reflector } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';

import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { AppConfig } from './config/configuration';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // Small JSON bodies only: blocks oversized-payload abuse.
    bodyParser: false,
  });
  const config = app.get(ConfigService<AppConfig, true>);
  const { port, apiPrefix, corsOrigins, env } = config.get('app', { infer: true });

  app.useBodyParser('json', { limit: '100kb' });
  // Behind a reverse proxy (nginx / load balancer): use the real client IP for rate limits.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(
    helmet({
      // A pure JSON API: nothing may be framed or embedded.
      crossOriginResourcePolicy: { policy: 'same-site' },
      contentSecurityPolicy: env === 'production' ? undefined : false,
    }),
  );
  app.enableCors({ origin: corsOrigins, credentials: corsOrigins !== '*' });
  app.setGlobalPrefix(apiPrefix);
  app.enableVersioning({ type: VersioningType.URI });
  app.enableShutdownHooks();

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));
  app.useGlobalFilters(new AllExceptionsFilter());

  if (env !== 'production') {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('Misk API')
        .setDescription('واجهة برمجة تطبيق مسك')
        .setVersion('1.0')
        .addBearerAuth()
        .build(),
    );
    SwaggerModule.setup('docs', app, document);
  }

  await app.listen(port, env === 'production' ? '127.0.0.1' : '0.0.0.0');
  Logger.log(`🚀 Misk API on http://localhost:${port}/${apiPrefix}  ·  docs: /docs`, 'Bootstrap');
}

void bootstrap();
