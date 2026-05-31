import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from './common/logger/logger.module';
import { RequestIdMiddleware } from './common/logger/request-id.middleware';
import { ConfigModule } from './config/config.module';
import { PrismaModule } from './database/prisma.module';
import { ItunesModule } from './integrations/itunes/itunes.module';
import { AdminModule } from './modules/admin/admin.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { AuthModule } from './modules/auth/auth.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { HealthModule } from './modules/health/health.module';
import { HistoryModule } from './modules/history/history.module';
import { MpdPlaylistsModule } from './modules/mpd-playlists/mpd-playlists.module';
import { UserPlaylistsModule } from './modules/user-playlists/user-playlists.module';

@Module({
  imports: [
    ConfigModule,
    LoggerModule,
    // Per-IP rate limiting (global default; stricter limits on auth routes).
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }]),
    PrismaModule,
    ItunesModule,
    AuthModule,
    CatalogModule,
    HealthModule,
    HistoryModule,
    MpdPlaylistsModule,
    UserPlaylistsModule,
    AnalyticsModule,
    AdminModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }
}
