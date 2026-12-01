import cors from "cors";
import express from "express";
import type { CorsOptions } from "cors";
import type { ErrorRequestHandler } from "express";
import { config } from "../config.js";

const handleCorsError: ErrorRequestHandler = (error, _request, response, next) => {
  if (error instanceof Error && error.message === "Origin is not allowed by CORS.") {
    response.status(403).json({ error: "Origin is not allowed." });
    return;
  }

  next(error);
};

export function createApp() {
  const app = express();
  const corsOptions: CorsOptions = {
    origin(origin, callback) {
      if (!origin || config.allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }

      callback(new Error("Origin is not allowed by CORS."));
    }
  };

  app.disable("x-powered-by");
  app.use(cors(corsOptions));
  app.get("/api/health", (_request, response) => {
    response.json({
      service: "werewolf-api",
      status: "ok",
      timestamp: new Date().toISOString()
    });
  });
  app.use(handleCorsError);

  return app;
}
