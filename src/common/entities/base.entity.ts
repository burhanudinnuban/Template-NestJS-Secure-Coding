import {
  CreateDateColumn,
  DeleteDateColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Base columns for every table.
 * - UUID primary keys: not guessable/enumerable like auto-increment ids (helps against IDOR).
 * - `timestamptz`: always store time with timezone.
 * - Column names are snake_case in the database, camelCase in code.
 */
export abstract class AppBaseEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

/** Use for data that must be recoverable / auditable after "deletion". */
export abstract class SoftDeletableEntity extends AppBaseEntity {
  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
