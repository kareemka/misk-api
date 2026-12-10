import { Column, Entity, Index } from 'typeorm';

import { BaseEntity } from '../../common/entities/base.entity';

/** One movement of an expert's wallet (top-up by an admin, adjustment…). */
@Entity('wallet_transactions')
export class WalletTransaction extends BaseEntity {
  @Index()
  @Column('uuid')
  expertUserId!: string;

  /** Positive = money added, negative = money taken. */
  @Column({ type: 'int' })
  amount!: number;

  @Column({ type: 'int' })
  balanceAfter!: number;

  @Column({ type: 'varchar', length: 20 })
  type!: string;

  @Column({ type: 'varchar', length: 200, nullable: true })
  note!: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdBy!: string | null;

  /** Caller-supplied id that makes an operation idempotent (applied once even if sent twice). */
  @Index({ unique: true, where: '"reference" IS NOT NULL' })
  @Column({ type: 'varchar', length: 64, nullable: true })
  reference!: string | null;
}
