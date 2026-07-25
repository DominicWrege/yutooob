import "dotenv/config";

export const config = {
  port: parseInt(process.env.PORT || "3001", 10),
  corsOrigin: process.env.CORS_ORIGIN || "http://localhost:5173",
  jwtSecret: process.env.JWT_SECRET || "dev-secret-change-me",
  databasePath: process.env.DATABASE_PATH || "./data/yutooob.db",
} as const;
