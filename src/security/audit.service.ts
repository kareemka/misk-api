import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { AuditLog } from './audit-log.entity';

export interface AuditEntry {
  actorId: string;
  action: string;
  targetId?: string;
  meta?: Record<string, unknown>;
  ip?: string;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger('Audit');

  constructor(@InjectRepository(AuditLog) private readonly logs: Repository<AuditLog>) {}

  /** Never throws: an audit failure must not break the admin action itself. */
  async record(entry: AuditEntry): Promise<void> {
    try {
      await this.logs.save(
        this.logs.create({
          actorId: entry.actorId,
          action: entry.action,
          targetId: entry.targetId ?? null,
          meta: entry.meta ?? null,
          ip: entry.ip ?? null,
        }),
      );
      this.logger.log(`${entry.actorId} ${entry.action} ${entry.targetId ?? ''}`);
    } catch (error) {
      this.logger.error(`Failed to write audit log: ${(error as Error).message}`);
    }
  }
}
