import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import type { ErrorRequestHandler, Express, Request, RequestHandler } from "express";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import jwt, { type JwtPayload } from "jsonwebtoken";
import Database from "better-sqlite3";
import { z } from "zod";

type Role = "user" | "admin";
type AuthenticatedUser = { id: string; role: Role };
type UserRow = {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: Role;
};
type EventRow = {
  id: string;
  eventCode: string;
  name: string;
  venue: string;
  category: string;
  dateTime: string;
  ticketPrice: number;
  seatsAvailable: number;
  createdAt: string;
};

class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const emailSchema = z.string().trim().email().max(254);
const passwordSchema = z.string().min(8).max(72);
const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: emailSchema,
  password: passwordSchema
});
const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(72)
});
const eventSchema = z.object({
  eventCode: z.string().trim().min(2).max(32)
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, "Use letters, numbers, hyphens, or underscores"),
  name: z.string().trim().min(3).max(120),
  venue: z.string().trim().min(2).max(120),
  category: z.string().trim().min(2).max(40),
  dateTime: z.string().refine(
    (value) => Number.isFinite(Date.parse(value)) && /T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value),
    "Use a valid date and time with a timezone"
  ),
  ticketPrice: z.number().finite().min(0).max(1_000_000),
  seatsAvailable: z.number().int().min(0).max(1_000_000)
});
const ticketsSchema = z.object({ tickets: z.number().int().min(1).max(1_000) });
const seatsSchema = z.object({ seats: z.number().int().min(1).max(1_000_000) });
const searchSchema = z.object({
  name: z.string().trim().max(120).optional(),
  venue: z.string().trim().max(120).optional(),
  category: z.string().trim().max(40).optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  minPrice: z.coerce.number().finite().min(0).optional(),
  maxPrice: z.coerce.number().finite().min(0).optional()
});

function isUniqueConstraint(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error &&
    typeof error.code === "string" && error.code.includes("SQLITE_CONSTRAINT_UNIQUE");
}

function publicUser(user: Pick<UserRow, "id" | "name" | "email" | "role">) {
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}

function getRow<T>(database: Database.Database, sql: string, ...parameters: unknown[]): T | undefined {
  return database.prepare(sql).get(...parameters) as T | undefined;
}

function getRows<T>(database: Database.Database, sql: string, ...parameters: unknown[]): T[] {
  return database.prepare(sql).all(...parameters) as T[];
}

function routeId(request: Request): string {
  const { id } = request.params;
  if (typeof id !== "string") {
    throw new ApiError(400, "A valid resource ID is required");
  }
  return id;
}

function signToken(user: AuthenticatedUser, secret: string): string {
  return jwt.sign({ role: user.role }, secret, { subject: user.id, expiresIn: "1d" });
}

function authenticate(secret: string): RequestHandler {
  return (request, _response, next) => {
    const authorization = request.header("authorization");
    const [scheme, token] = authorization?.split(" ") ?? [];
    if (scheme !== "Bearer" || !token) {
      next(new ApiError(401, "A valid bearer token is required"));
      return;
    }

    try {
      const payload = jwt.verify(token, secret, { algorithms: ["HS256"] }) as JwtPayload;
      if (typeof payload.sub !== "string" ||
          (payload.role !== "user" && payload.role !== "admin")) {
        throw new ApiError(401, "The access token is invalid");
      }
      (request as Request & { auth: AuthenticatedUser }).auth = {
        id: payload.sub,
        role: payload.role
      };
      next();
    } catch (error) {
      next(error instanceof ApiError ? error : new ApiError(401, "The access token is invalid or expired"));
    }
  };
}

function requireAdmin(request: Request & { auth?: AuthenticatedUser }, _response: unknown, next: (error?: unknown) => void) {
  if (request.auth?.role !== "admin") {
    next(new ApiError(403, "Administrator access is required"));
    return;
  }
  next();
}

function getEvent(database: Database.Database, id: string): EventRow | undefined {
  return getRow<EventRow>(database, `
    SELECT id, event_code AS eventCode, name, venue, category,
           date_time AS dateTime, ticket_price AS ticketPrice,
           seats_available AS seatsAvailable, created_at AS createdAt
    FROM events WHERE id = ?
  `, id);
}

function getBooking(database: Database.Database, id: string) {
  return getRow<{
    id: string;
    userId: string;
    eventId: string;
    tickets: number;
    totalPrice: number;
    bookedAt: string;
    status: "confirmed" | "cancelled";
    eventCode: string;
    eventName: string;
    venue: string;
    category: string;
    dateTime: string;
    ticketPrice: number;
  }>(database, `
    SELECT b.id, b.user_id AS userId, b.event_id AS eventId, b.tickets,
           b.total_price AS totalPrice, b.booked_at AS bookedAt, b.status,
           e.event_code AS eventCode, e.name AS eventName, e.venue, e.category,
           e.date_time AS dateTime, e.ticket_price AS ticketPrice
    FROM bookings b
    JOIN events e ON e.id = b.event_id
    WHERE b.id = ?
  `, id);
}

export function createApp(
  database: Database.Database,
  jwtSecret: string,
  webOrigin = "http://localhost:5173"
): Express {
  if (jwtSecret.length < 32) {
    throw new Error("JWT_SECRET must be at least 32 characters long");
  }

  const app = express();
  const requireAuth = authenticate(jwtSecret);
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ origin: webOrigin }));
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (_request, response) => {
    response.json({ status: "ok" });
  });

  app.post("/api/auth/register", async (request, response) => {
    const input = registerSchema.parse(request.body);
    const user = {
      id: randomUUID(),
      name: input.name,
      email: input.email.toLowerCase(),
      role: "user" as const
    };

    try {
      database.prepare(`
        INSERT INTO users (id, name, email, password_hash, role)
        VALUES (?, ?, ?, ?, ?)
      `).run(user.id, user.name, user.email, await bcrypt.hash(input.password, 12), user.role);
    } catch (error) {
      if (isUniqueConstraint(error)) {
        throw new ApiError(409, "An account with this email already exists");
      }
      throw error;
    }

    response.status(201).json({ user, token: signToken(user, jwtSecret) });
  });

  app.post("/api/auth/login", async (request, response) => {
    const input = loginSchema.parse(request.body);
    const user = getRow<UserRow>(database, `
      SELECT id, name, email, password_hash, role FROM users WHERE email = ?
    `, input.email.toLowerCase());
    if (!user || !(await bcrypt.compare(input.password, user.password_hash))) {
      throw new ApiError(401, "Email or password is incorrect");
    }
    response.json({ user: publicUser(user), token: signToken(user, jwtSecret) });
  });

  app.get("/api/events", (_request, response) => {
    const events = getRows<EventRow>(database, `
      SELECT id, event_code AS eventCode, name, venue, category,
             date_time AS dateTime, ticket_price AS ticketPrice,
             seats_available AS seatsAvailable, created_at AS createdAt
      FROM events
      WHERE date_time > ?
      ORDER BY date_time ASC
    `, new Date().toISOString());
    response.json({ events });
  });

  app.get("/api/events/search", (request, response) => {
    const filters = searchSchema.parse(request.query);
    if (filters.minPrice !== undefined && filters.maxPrice !== undefined &&
        filters.minPrice > filters.maxPrice) {
      throw new ApiError(400, "Minimum price must not exceed maximum price");
    }
    if (filters.dateFrom && !/^\d{4}-\d{2}-\d{2}$/.test(filters.dateFrom)) {
      throw new ApiError(400, "dateFrom must use YYYY-MM-DD format");
    }
    if (filters.dateTo && !/^\d{4}-\d{2}-\d{2}$/.test(filters.dateTo)) {
      throw new ApiError(400, "dateTo must use YYYY-MM-DD format");
    }
    if (filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo) {
      throw new ApiError(400, "Start date must not be after end date");
    }

    const clauses = ["date_time > ?"];
    const parameters: (string | number)[] = [new Date().toISOString()];
    if (filters.name) {
      clauses.push("name LIKE ? COLLATE NOCASE");
      parameters.push(`%${filters.name}%`);
    }
    if (filters.venue) {
      clauses.push("venue LIKE ? COLLATE NOCASE");
      parameters.push(`%${filters.venue}%`);
    }
    if (filters.category) {
      clauses.push("category = ? COLLATE NOCASE");
      parameters.push(filters.category);
    }
    if (filters.dateFrom) {
      clauses.push("date_time >= ?");
      parameters.push(`${filters.dateFrom}T00:00:00.000Z`);
    }
    if (filters.dateTo) {
      clauses.push("date_time <= ?");
      parameters.push(`${filters.dateTo}T23:59:59.999Z`);
    }
    if (filters.minPrice !== undefined) {
      clauses.push("ticket_price >= ?");
      parameters.push(filters.minPrice);
    }
    if (filters.maxPrice !== undefined) {
      clauses.push("ticket_price <= ?");
      parameters.push(filters.maxPrice);
    }

    const events = getRows<EventRow>(database, `
      SELECT id, event_code AS eventCode, name, venue, category,
             date_time AS dateTime, ticket_price AS ticketPrice,
             seats_available AS seatsAvailable, created_at AS createdAt
      FROM events
      WHERE ${clauses.join(" AND ")}
      ORDER BY date_time ASC
    `, ...parameters);
    response.json({ events });
  });

  app.post("/api/events", requireAuth, requireAdmin, (request, response) => {
    const input = eventSchema.parse(request.body);
    const event = {
      id: randomUUID(),
      eventCode: input.eventCode.toUpperCase(),
      name: input.name,
      venue: input.venue,
      category: input.category,
      dateTime: new Date(input.dateTime).toISOString(),
      ticketPrice: input.ticketPrice,
      seatsAvailable: input.seatsAvailable
    };
    try {
      database.prepare(`
        INSERT INTO events (id, event_code, name, venue, category, date_time, ticket_price, seats_available)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        event.id, event.eventCode, event.name, event.venue, event.category,
        event.dateTime, event.ticketPrice, event.seatsAvailable
      );
    } catch (error) {
      if (isUniqueConstraint(error)) {
        throw new ApiError(409, "An event with this event code already exists");
      }
      throw error;
    }
    response.status(201).json({ event: getEvent(database, event.id) });
  });

  app.put("/api/events/:id", requireAuth, requireAdmin, (request, response) => {
    const input = eventSchema.parse(request.body);
    const id = routeId(request);
    if (!getEvent(database, id)) {
      throw new ApiError(404, "Event not found");
    }
    try {
      database.prepare(`
        UPDATE events
        SET event_code = ?, name = ?, venue = ?, category = ?, date_time = ?,
            ticket_price = ?, seats_available = ?
        WHERE id = ?
      `).run(
        input.eventCode.toUpperCase(), input.name, input.venue, input.category,
        new Date(input.dateTime).toISOString(), input.ticketPrice,
        input.seatsAvailable, id
      );
    } catch (error) {
      if (isUniqueConstraint(error)) {
        throw new ApiError(409, "An event with this event code already exists");
      }
      throw error;
    }
    response.json({ event: getEvent(database, id) });
  });

  app.delete("/api/events/:id", requireAuth, requireAdmin, (request, response) => {
    const id = routeId(request);
    const result = database.prepare("DELETE FROM events WHERE id = ?").run(id);
    if (result.changes === 0) {
      throw new ApiError(404, "Event not found");
    }
    response.status(204).end();
  });

  app.post("/api/events/:id/add-seats", requireAuth, requireAdmin, (request, response) => {
    const { seats } = seatsSchema.parse(request.body);
    const id = routeId(request);
    const addSeats = database.transaction(() => {
      const result = database.prepare(`
        UPDATE events SET seats_available = seats_available + ?
        WHERE id = ?
      `).run(seats, id);
      if (result.changes === 0) {
        throw new ApiError(404, "Event not found");
      }
    });
    addSeats.immediate();
    response.json({ event: getEvent(database, id) });
  });

  app.post("/api/events/:id/book", requireAuth, (request: Request & { auth?: AuthenticatedUser }, response) => {
    const { tickets } = ticketsSchema.parse(request.body);
    const eventId = routeId(request);
    const book = database.transaction(() => {
      const event = getRow<Pick<EventRow, "id" | "dateTime" | "ticketPrice" | "seatsAvailable">>(database, `
        SELECT id, date_time AS dateTime, ticket_price AS ticketPrice,
               seats_available AS seatsAvailable
        FROM events WHERE id = ?
      `, eventId);
      if (!event) {
        throw new ApiError(404, "Event not found");
      }
      if (new Date(event.dateTime).getTime() <= Date.now()) {
        throw new ApiError(409, "This event has already started");
      }
      if (tickets > event.seatsAvailable) {
        throw new ApiError(409, "There are not enough seats available");
      }
      const seatUpdate = database.prepare(`
        UPDATE events SET seats_available = seats_available - ?
        WHERE id = ? AND seats_available >= ?
      `).run(tickets, eventId, tickets);
      if (seatUpdate.changes !== 1) {
        throw new ApiError(409, "There are not enough seats available");
      }
      const bookingId = randomUUID();
      database.prepare(`
        INSERT INTO bookings (id, user_id, event_id, tickets, total_price, booked_at, status)
        VALUES (?, ?, ?, ?, ?, ?, 'confirmed')
      `).run(
        bookingId, request.auth!.id, eventId, tickets,
        event.ticketPrice * tickets, new Date().toISOString()
      );
      return bookingId;
    });
    const bookingId = book.immediate();
    response.status(201).json({ booking: getBooking(database, bookingId) });
  });

  app.get("/api/bookings/me", requireAuth, (request: Request & { auth?: AuthenticatedUser }, response) => {
    const bookings = getRows<{
      id: string;
      tickets: number;
      totalPrice: number;
      bookedAt: string;
      status: "confirmed" | "cancelled";
      eventId: string;
      eventCode: string;
      eventName: string;
      venue: string;
      category: string;
      dateTime: string;
      ticketPrice: number;
      seatsAvailable: number;
    }>(database, `
      SELECT b.id, b.tickets, b.total_price AS totalPrice,
             b.booked_at AS bookedAt, b.status,
             e.id AS eventId, e.event_code AS eventCode, e.name AS eventName,
             e.venue, e.category, e.date_time AS dateTime, e.ticket_price AS ticketPrice,
             e.seats_available AS seatsAvailable
      FROM bookings b
      JOIN events e ON e.id = b.event_id
      WHERE b.user_id = ?
      ORDER BY b.booked_at DESC
    `, request.auth!.id);
    response.json({
      bookings: bookings.map((row) => {
        return {
          id: row.id,
          tickets: row.tickets,
          totalPrice: row.totalPrice,
          bookedAt: row.bookedAt,
          status: row.status,
          event: {
            id: row.eventId,
            eventCode: row.eventCode,
            name: row.eventName,
            venue: row.venue,
            category: row.category,
            dateTime: row.dateTime,
            ticketPrice: row.ticketPrice,
            seatsAvailable: row.seatsAvailable
          }
        };
      })
    });
  });

  app.post("/api/bookings/:id/cancel", requireAuth, (request: Request & { auth?: AuthenticatedUser }, response) => {
    const id = routeId(request);
    const cancel = database.transaction(() => {
      const booking = getRow<{
        id: string;
        userId: string;
        eventId: string;
        tickets: number;
        status: "confirmed" | "cancelled";
        dateTime: string;
      }>(database, `
        SELECT b.id, b.user_id AS userId, b.event_id AS eventId,
               b.tickets, b.status, e.date_time AS dateTime
        FROM bookings b JOIN events e ON e.id = b.event_id
        WHERE b.id = ?
      `, id);
      if (!booking) {
        throw new ApiError(404, "Booking not found");
      }
      if (booking.userId !== request.auth!.id) {
        throw new ApiError(403, "You can only cancel your own bookings");
      }
      if (booking.status === "cancelled") {
        throw new ApiError(409, "This booking has already been cancelled");
      }
      if (new Date(booking.dateTime).getTime() <= Date.now()) {
        throw new ApiError(409, "Bookings cannot be cancelled after an event starts");
      }
      const updated = database.prepare(`
        UPDATE bookings SET status = 'cancelled'
        WHERE id = ? AND status = 'confirmed'
      `).run(booking.id);
      if (updated.changes !== 1) {
        throw new ApiError(409, "This booking has already been cancelled");
      }
      database.prepare(`
        UPDATE events SET seats_available = seats_available + ?
        WHERE id = ?
      `).run(booking.tickets, booking.eventId);
    });
    cancel.immediate();
    response.json({ booking: getBooking(database, id) });
  });

  app.use((_request, response) => {
    response.status(404).json({ error: "Route not found" });
  });

  const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
    if (error instanceof ApiError) {
      response.status(error.status).json({ error: error.message });
      return;
    }
    if (error instanceof z.ZodError) {
      response.status(400).json({
        error: "Invalid request data",
        details: error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message
        }))
      });
      return;
    }
    if (error instanceof SyntaxError && "body" in error) {
      response.status(400).json({ error: "Request body must contain valid JSON" });
      return;
    }
    if (typeof error === "object" && error !== null && "code" in error &&
        typeof error.code === "string" && error.code.includes("SQLITE_CONSTRAINT_FOREIGNKEY")) {
      response.status(409).json({
        error: "This event cannot be deleted while bookings still exist"
      });
      return;
    }
    console.error("Unhandled API error:", error);
    response.status(500).json({ error: "An unexpected server error occurred" });
  };
  app.use(errorHandler);

  return app;
}

export async function ensureAdminAccount(
  database: Database.Database,
  email: string,
  password: string,
  name = "Event Admin"
): Promise<void> {
  const normalizedEmail = emailSchema.parse(email).toLowerCase();
  passwordSchema.parse(password);
  const existing = getRow<{ id: string; role: Role }>(
    database,
    "SELECT id, role FROM users WHERE email = ?",
    normalizedEmail
  );
  if (existing) {
    if (existing.role !== "admin") {
      throw new Error(`Cannot bootstrap admin: ${normalizedEmail} already belongs to a non-admin user`);
    }
    return;
  }
  database.prepare(`
    INSERT INTO users (id, name, email, password_hash, role)
    VALUES (?, ?, ?, ?, 'admin')
  `).run(randomUUID(), name, normalizedEmail, await bcrypt.hash(password, 12));
}
