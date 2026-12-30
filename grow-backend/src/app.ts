import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import cookieParser from "cookie-parser";
import passport from "passport";
import compression from "compression";
import rateLimit from "express-rate-limit";
import { userRoutes } from "./modules/user/index.js";
import { categoryRoutes } from "./modules/category/index.js";
import { jobRoutes } from "./modules/job/index.js";
import { courseRoutes, comboRoutes } from "./modules/course/index.js";
import { assessmentRoutes } from "./modules/assessment/index.js";
import { quizRoutes } from "./modules/quiz/index.js";
import { assignmentRoutes } from "./modules/assignment/index.js";
import { siteContentRoutes } from "./modules/siteContent/index.js";
import { settingsRoutes } from "./modules/settings/index.js";
import { statusRoutes } from "./modules/status/index.js";
import { liveClassRoutes } from "./modules/liveClass/index.js";
import blogRoutes from "./modules/blog/routes/blog.route.js";
import eventRoutes from "./modules/event/routes/event.route.js";
import paymentMethodRoutes from "./modules/payment/routes/payment-method.route.js";
import orderRoutes from "./modules/order/routes/order.route.js";
import teamRoutes from "./modules/team/routes/team.routes.js";
import roleRoutes from "./modules/team/routes/role.routes.js";
import googleRoutes from "./modules/user/routes/google.routes.js";
import analyticsRoutes from "./modules/analytics/analytics.route.js";
import ticketRoutes from "./modules/ticket/route/ticket.route.js";
import contactRoutes from "./modules/contact/routes/contact.route.js";
import certificateRoutes from "./modules/certificate/routes/certificate.routes.js";
import trialBookingRoutes from "./modules/trialBooking/routes/trialBooking.route.js";
import batchRoutes from "./modules/batch/routes/batch.route.js";
import trackingRoutes from "./modules/tracking/routes/tracking.route.js";
import couponRoutes from "./modules/coupon/routes/coupon.route.js";
import agentRoutes from "./modules/agent/routes/agent.routes.js";
import { ENV } from "./config/env.js";
import "./config/passport.js";
// Security middleware imports
import {
  helmetConfig,
  globalRateLimiter,
  authRateLimiter,
  preventParamPollution,
  requestSizeLimiter,
  mongoSanitize,
  securityHeaders,
  hidePoweredBy,
  validateContentType,
  requestTimeout,
  securityLogger,
} from "./middleware/security.middleware.js";
import { verifyToken, optionalAuth } from "./middleware/auth.middleware.js";
import { publicErrorMessage, publicErrorStatus } from "@/utils/publicError";

export const createApp = () => {
  const app = express();
  // proxy trust for rate limiting and secure cookies
  app.set("trust proxy", 1);

  // ====================================
  // SECURITY LAYER 0: CORS (Must be FIRST)
  // ====================================
  const corsOptions = {
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void
    ) => {
      // Allowed origins
      const isLocalOrLan = (orig: string) => {
        return (
          /^https?:\/\/localhost(:\d+)?$/.test(orig) ||
          /^https?:\/\/127\.0\.0\.1(:\d+)?$/.test(orig) ||
          /^https?:\/\/10\.\d{1,3}\.\d{1,3}\.\d{1,3}(:\d+)?$/.test(orig) ||
          /^https?:\/\/192\.168\.\d{1,3}\.\d{1,3}(:\d+)?$/.test(orig) ||
          /^https?:\/\/172\.(1[6-9]|2[0-9]|3[0-1])\.\d{1,3}\.\d{1,3}(:\d+)?$/.test(orig)
        );
      };

      const isProduction = ENV.NODE_ENV === "production";
      const allowedOrigins = [
        "https://learnandgrow.io",
        "https://www.learnandgrow.io",
        "http://localhost:3000",
        "http://localhost:3001",
      ];

      // Normalize incoming origin (remove trailing slashes)
      const normalizedOrigin = origin?.replace(/\/+$/, "");

      // Allow requests with no origin, matched origins, or local network IPs in development
      if (
        !normalizedOrigin ||
        allowedOrigins.includes(normalizedOrigin) ||
        (!isProduction && isLocalOrLan(normalizedOrigin))
      ) {
        callback(null, true);
      } else {
        console.error(`[CORS Blocked] Unauthorized origin: ${origin}. Only https://learnandgrow.io is allowed.`);
        callback(new Error(`CORS blocked: Only https://learnandgrow.io is permitted.`));
      }
    },
    credentials: true,
    maxAge: 86400, // Cache preflight for 24 hours
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS", "HEAD"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-CSRF-Token",
      "X-Requested-With",
      "Accept",
      "Idempotency-Key",
      "X-Idempotency-Key",
    ],
    exposedHeaders: ["Content-Length", "X-JSON-Response-Length"],
    optionsSuccessStatus: 204,
    preflightContinue: false,
  };

  app.use(cors(corsOptions));

  // ====================================
  // SECURITY LAYER 1: Basic Security Headers
  // ====================================
  app.use(helmetConfig); // Security headers
  app.use(securityHeaders); // Custom security headers
  app.use(hidePoweredBy); // Hide server info

  // ====================================
  // SECURITY LAYER 2: Rate Limiting & DDoS Protection
  // ====================================
  app.use(globalRateLimiter); // Global rate limit

  // ====================================
  // SECURITY LAYER 3: Input Validation & Sanitization
  // ====================================
  app.use(validateContentType); // Validate Content-Type header
  app.use(requestTimeout(50000)); // 50 second timeout
  app.use(express.json(requestSizeLimiter.json));
  app.use(express.urlencoded(requestSizeLimiter.urlencoded));
  app.use(mongoSanitize); // Prevent NoSQL injection
  app.use(preventParamPollution); // Prevent parameter pollution

  // ====================================
  // SECURITY LAYER 4: Logging & Monitoring
  // ====================================
  app.use(morgan("combined")); // HTTP request logging
  app.use(securityLogger); // Security event logging

  // ====================================
  // SECURITY LAYER 5: Cookie & Session
  // ====================================
  app.use(cookieParser()); // Parse cookies

  // ====================================
  // SECURITY LAYER 6: Authentication (Passport)
  // ====================================
  app.use(passport.initialize());

  // hpme page check
    app.get("/", (_req, res) => {
      res.status(200).json({ message: "Welcome to Learn & Grow API" });
    });
  app.get(["/api", "/api/"], (_req, res) => {
    res.status(200).json({
      success: true,
      message: "Learn & Grow API is running",
    });
  });
  // Do not enable Passport sessions; app uses stateless JWT

  // ====================================
  // SECURITY LAYER 7: Performance Monitoring
  // ====================================
  app.use(async (req, res, next) => {
    const start = Date.now();
    res.on("finish", () => {
      // Performance monitoring disabled
    });
    next();
  });

  // Health check routes
  app.get("/health", (_req, res) => {
    res.status(200).json({ status: "ok" });
  });

  app.get("/time", (_req, res) => {
    res.status(200).json({ time: new Date().toISOString() });
  });

  const mountApiRoute = (path: string, routeHandler: express.Handler) => {
    // Primary route namespace.
    app.use(`/api${path}`, routeHandler);
    // Compatibility for proxies that strip /api.
    app.use(path, routeHandler);
  };

  // Authentication routes
  mountApiRoute("/auth", googleRoutes);
  mountApiRoute("/users", userRoutes);
  mountApiRoute("/user", userRoutes);

  // Other routes
  mountApiRoute("/category", categoryRoutes);
  mountApiRoute("/blog", blogRoutes);
  mountApiRoute("/events", eventRoutes);
  mountApiRoute("/payment-methods", paymentMethodRoutes);
  mountApiRoute("/orders", orderRoutes);
  mountApiRoute("/team", teamRoutes);
  mountApiRoute("/roles", roleRoutes);
  mountApiRoute("/job", jobRoutes);
  mountApiRoute("/course", courseRoutes);
  mountApiRoute("/combo", comboRoutes);
  mountApiRoute("/live-classes", liveClassRoutes);
  mountApiRoute("/assessment", assessmentRoutes);
  mountApiRoute("/quiz", quizRoutes);
  mountApiRoute("/assignment", assignmentRoutes);
  mountApiRoute("/status", statusRoutes);
  mountApiRoute("/v1/status", statusRoutes);
  mountApiRoute("/analytics", analyticsRoutes);
  mountApiRoute("/tickets", ticketRoutes);
  mountApiRoute("/contact", contactRoutes);
  mountApiRoute("/certificates", certificateRoutes);
  mountApiRoute("/site-content", siteContentRoutes);
  mountApiRoute("/v1/site-content", siteContentRoutes);
  mountApiRoute("/settings", settingsRoutes);
  mountApiRoute("/v1/settings", settingsRoutes);
  mountApiRoute("/trial-booking", trialBookingRoutes);
  mountApiRoute("/trials", trialBookingRoutes);
  mountApiRoute("/batches", batchRoutes);
  mountApiRoute("/tracking", trackingRoutes);
  mountApiRoute("/coupon", couponRoutes);
  mountApiRoute("/coupons", couponRoutes);
  mountApiRoute("/agent", agentRoutes);
  mountApiRoute("/v1/agent", agentRoutes);

  // 404 handler - Ensure CORS headers on 404
  app.use((_req, res) => {
    res.header(
      "Access-Control-Allow-Origin",
      (res.getHeader("Access-Control-Allow-Origin") as string) || "*"
    );
    res.header("Access-Control-Allow-Credentials", "true");
    res.status(404).json({ success: false, message: "Not Found" });
  });

  // Global error handler - Ensure CORS headers on errors
  app.use(
    (
      err: any,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      // Error logged by morgan middleware

      // Ensure CORS headers are present on error responses
      res.header(
        "Access-Control-Allow-Origin",
        (res.getHeader("Access-Control-Allow-Origin") as string) || "*"
      );
      res.header("Access-Control-Allow-Credentials", "true");
      res.header(
        "Access-Control-Allow-Methods",
        "GET,POST,PUT,DELETE,PATCH,OPTIONS,HEAD"
      );
      res.header(
        "Access-Control-Allow-Headers",
        "Content-Type,Authorization,X-CSRF-Token,X-Requested-With,Accept"
      );

      // Never forward the raw driver message: a Mongoose CastError reads
      // `Cast to ObjectId failed for value "x" ... for model "Event"`, which
      // leaks the model name and collection path and turns a client mistake
      // into a 500.
      res.status(publicErrorStatus(err)).json({
        success: false,
        message: publicErrorMessage(err),
        error:
          process.env.NODE_ENV === "development"
            ? publicErrorMessage(err, err.message)
            : undefined,
      });
    }
  );

  return app;
};
