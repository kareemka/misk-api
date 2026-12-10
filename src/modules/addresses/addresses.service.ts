import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';

import { GeoService } from '../geo/geo.service';
import { CreateAddressDto, UpdateAddressDto } from './dto/address.dto';
import { UserAddress } from './user-address.entity';

export const MAX_ADDRESSES = 10;

@Injectable()
export class AddressesService {
  constructor(
    @InjectRepository(UserAddress) private readonly addresses: Repository<UserAddress>,
    private readonly dataSource: DataSource,
    private readonly geo: GeoService,
  ) {}

  /** Default first, then newest. */
  list(userId: string): Promise<UserAddress[]> {
    return this.addresses.find({
      where: { userId },
      order: { isDefault: 'DESC', createdAt: 'DESC' },
    });
  }

  async create(userId: string, dto: CreateAddressDto): Promise<UserAddress> {
    await this.geo.assertInside(dto.governorate, dto.latitude, dto.longitude);
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(UserAddress);
      const count = await repo.count({ where: { userId } });
      if (count >= MAX_ADDRESSES) {
        throw new BadRequestException(`تقدرين تحفظين ${MAX_ADDRESSES} عناوين كحد أقصى`);
      }
      // The first address is the default one.
      return repo.save(repo.create({ ...dto, userId, isDefault: count === 0 }));
    });
  }

  async update(userId: string, id: string, dto: UpdateAddressDto): Promise<UserAddress> {
    const address = await this.own(userId, id);
    const next = { ...address, ...dto };
    if (dto.governorate || dto.latitude !== undefined || dto.longitude !== undefined) {
      await this.geo.assertInside(next.governorate, next.latitude, next.longitude);
    }
    Object.assign(address, dto);
    return this.addresses.save(address);
  }

  /** Exactly one default per user, switched in one transaction. */
  async makeDefault(userId: string, id: string): Promise<UserAddress[]> {
    await this.own(userId, id);
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(UserAddress);
      await repo.update({ userId }, { isDefault: false });
      await repo.update({ id, userId }, { isDefault: true });
    });
    return this.list(userId);
  }

  /** Deleting the default promotes the newest remaining address. */
  async remove(userId: string, id: string): Promise<UserAddress[]> {
    const address = await this.own(userId, id);
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(UserAddress);
      await repo.delete({ id, userId });
      if (address.isDefault) {
        const next = await repo.findOne({ where: { userId }, order: { createdAt: 'DESC' } });
        if (next) await repo.update({ id: next.id }, { isDefault: true });
      }
    });
    return this.list(userId);
  }

  private async own(userId: string, id: string): Promise<UserAddress> {
    const address = await this.addresses.findOne({ where: { id, userId } });
    if (!address) throw new NotFoundException('العنوان غير موجود');
    return address;
  }
}
