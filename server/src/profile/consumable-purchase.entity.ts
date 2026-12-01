import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity({ name: 'consumable_purchase' })
export class ConsumablePurchase {
  @PrimaryColumn('uuid', { name: 'player_id' })
  playerId: string;

  @PrimaryColumn({ name: 'request_id', type: 'varchar', length: 64 })
  requestId: string;

  @Column({ type: 'varchar', length: 32 })
  key: string;

  @Column({ type: 'integer' })
  quantity: number;
}
