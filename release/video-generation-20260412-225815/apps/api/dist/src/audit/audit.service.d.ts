import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
export declare class AuditService {
    private readonly prisma;
    constructor(prisma: PrismaService);
    log(actorId: string, action: string, entityType: string, entityId: string, metadata?: Record<string, unknown>): Prisma.Prisma__AuditLogClient<{
        id: string;
        createdAt: Date;
        action: string;
        entityType: string;
        entityId: string;
        metadata: Prisma.JsonValue | null;
        actorId: string;
    }, never, import("@prisma/client/runtime/library").DefaultArgs, Prisma.PrismaClientOptions>;
}
