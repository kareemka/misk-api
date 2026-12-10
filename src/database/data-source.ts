import 'dotenv/config';
import 'reflect-metadata';
import { DataSource } from 'typeorm';

import { SnakeNamingStrategy } from './snake-naming.strategy';

/** Used by the TypeORM CLI (migrations) and the seed script. */
export default new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST ?? 'localhost',
  port: Number(process.env.DB_PORT ?? 5432),
  username: process.env.DB_USERNAME ?? 'misk',
  password: process.env.DB_PASSWORD ?? '',
  database: process.env.DB_NAME ?? 'misk',
  namingStrategy: new SnakeNamingStrategy(),
  entities: [__dirname + '/../**/*.entity{.ts,.js}'],
  migrations: [__dirname + '/migrations/*{.ts,.js}'],
  synchronize: false,
});
