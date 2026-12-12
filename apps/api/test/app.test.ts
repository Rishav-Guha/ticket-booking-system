import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import bcrypt from "bcryptjs";
import request from "supertest";
import type { Express } from "express";
import type Database from "better-sqlite3";
import { createApp } from "../src/app.js";
import { createDatabase } from "../src/database.js";
import { seedSampleEvents } from "../src/seed.js";

const jwtSecret = "test-secret-with-more-than-thirty-two-characters";

describe("Event Ticket Booking API", () => {
  let directory: string;
  let database: Database.Database;
  let app: Express;
  let adminToken: string;

  beforeEach(async () => {
    directory = mkdtempSync(path.join(tmpdir(), "ticketing-test-"));
    database = createDatabase(path.join(directory, "test.sqlite"));
    app = createApp(database, jwtSecret);
    const passwordHash = await bcrypt.hash("Admin-pass-123", 4);
    database.prepare(`
      INSERT INTO users (id, name, email, password_hash, role)
      VALUES (?, ?, ?, ?, ?)
    `).run("admin-id", "Test Admin", "admin@example.com", passwordHash, "admin");
    const login = await request(app)
      .post("/api/auth/login")
      .send({ email: "admin@example.com", password: "Admin-pass-123" });
    adminToken = login.body.token as string;
  });

  afterEach(() => {
    database.close();
    rmSync(directory, { recursive: true, force: true });
  });

  async function register(email: string) {
    return request(app)
      .post("/api/auth/register")
      .send({ name: "Test User", email, password: "User-pass-123" });
  }

  async function createEvent(overrides: Record<string, unknown> = {}) {
    const result = await request(app)
      .post("/api/events")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        eventCode: `EVT-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
        name: "Live at the Hall",
        venue: "Grand Hall",
        category: "concert",
        dateTime: new Date(Date.now() + 86_400_000).toISOString(),
        ticketPrice: 42.5,
        seatsAvailable: 5,
        ...overrides
      });
    assert.equal(result.status, 201, result.body.error);
    return result.body.event as {
      id: string;
      eventCode: string;
      seatsAvailable: number;
    };
  }

  async function authToken(email: string) {
    const registration = await register(email);
    assert.equal(registration.status, 201, registration.body.error);
    return registration.body.token as string;
  }

  it("registers users, rejects duplicate emails, and logs in", async () => {
    const registration = await register("person@example.com");
    assert.equal(registration.status, 201);
    assert.equal(registration.body.user.email, "person@example.com");
    assert.equal(registration.body.user.role, "user");
    assert.equal(typeof registration.body.token, "string");

    const duplicate = await register("person@example.com");
    assert.equal(duplicate.status, 409);

    const login = await request(app)
      .post("/api/auth/login")
      .send({ email: "person@example.com", password: "User-pass-123" });
    assert.equal(login.status, 200);
    assert.equal(login.body.user.email, "person@example.com");
  });

  it("requires admin access and rejects duplicate event codes", async () => {
    const userToken = await authToken("regular@example.com");
    const forbidden = await request(app)
      .post("/api/events")
      .set("Authorization", `Bearer ${userToken}`)
      .send({ name: "Not allowed" });
    assert.equal(forbidden.status, 403);

    const first = await createEvent({ eventCode: "UNIQUE-001" });
    const duplicate = await request(app)
      .post("/api/events")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        eventCode: "unique-001",
        name: "Different Event",
        venue: "Riverside Arena",
        category: "sports",
        dateTime: new Date(Date.now() + 172_800_000).toISOString(),
        ticketPrice: 30,
        seatsAvailable: 10
      });
    assert.equal(duplicate.status, 409);
    assert.equal(first.eventCode, "UNIQUE-001");
  });

  it("searches upcoming events by category, venue, and price range", async () => {
    await createEvent({ category: "conference", venue: "North Hall", ticketPrice: 60 });
    await createEvent({ category: "sports", venue: "North Hall", ticketPrice: 60 });
    const eventDay = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const result = await request(app)
      .get(`/api/events/search?name=Live&category=conference&venue=hall&dateFrom=${eventDay}&dateTo=${eventDay}&minPrice=40&maxPrice=70`);

    assert.equal(result.status, 200);
    assert.equal(result.body.events.length, 1);
    assert.equal(result.body.events[0].category, "conference");
  });

  it("allows administrators to update, add seats, and delete an event", async () => {
    const event = await createEvent();
    const update = await request(app)
      .put(`/api/events/${event.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        eventCode: event.eventCode,
        name: "Live at the New Hall",
        venue: "New Hall",
        category: "concert",
        dateTime: new Date(Date.now() + 86_400_000).toISOString(),
        ticketPrice: 55,
        seatsAvailable: 5
      });
    assert.equal(update.status, 200);
    assert.equal(update.body.event.name, "Live at the New Hall");

    const seats = await request(app)
      .post(`/api/events/${event.id}/add-seats`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ seats: 10 });
    assert.equal(seats.status, 200);
    assert.equal(seats.body.event.seatsAvailable, 15);

    const deletion = await request(app)
      .delete(`/api/events/${event.id}`)
      .set("Authorization", `Bearer ${adminToken}`);
    assert.equal(deletion.status, 204);
  });

  it("rejects invalid and over-capacity bookings without changing seats", async () => {
    const event = await createEvent();
    const token = await authToken("booker@example.com");

    for (const tickets of [0, 1.5, 6]) {
      const result = await request(app)
        .post(`/api/events/${event.id}/book`)
        .set("Authorization", `Bearer ${token}`)
        .send({ tickets });
      assert.ok([400, 409].includes(result.status));
    }

    const events = await request(app).get("/api/events");
    assert.equal(events.body.events[0].seatsAvailable, 5);
  });

  it("books tickets at the current price and restores seats on owner cancellation", async () => {
    const event = await createEvent();
    const token = await authToken("owner@example.com");
    const booking = await request(app)
      .post(`/api/events/${event.id}/book`)
      .set("Authorization", `Bearer ${token}`)
      .send({ tickets: 2 });

    assert.equal(booking.status, 201, booking.body.error);
    assert.equal(booking.body.booking.totalPrice, 85);
    assert.equal(booking.body.booking.status, "confirmed");

    const strangerToken = await authToken("stranger@example.com");
    const forbidden = await request(app)
      .post(`/api/bookings/${booking.body.booking.id}/cancel`)
      .set("Authorization", `Bearer ${strangerToken}`);
    assert.equal(forbidden.status, 403);

    const cancellation = await request(app)
      .post(`/api/bookings/${booking.body.booking.id}/cancel`)
      .set("Authorization", `Bearer ${token}`);
    assert.equal(cancellation.status, 200);
    assert.equal(cancellation.body.booking.status, "cancelled");

    const repeated = await request(app)
      .post(`/api/bookings/${booking.body.booking.id}/cancel`)
      .set("Authorization", `Bearer ${token}`);
    assert.equal(repeated.status, 409);

    const myBookings = await request(app)
      .get("/api/bookings/me")
      .set("Authorization", `Bearer ${token}`);
    assert.equal(myBookings.body.bookings.length, 1);
    assert.equal(myBookings.body.bookings[0].status, "cancelled");
    assert.equal(myBookings.body.bookings[0].event.seatsAvailable, 5);

    const events = await request(app).get("/api/events");
    assert.equal(events.body.events[0].seatsAvailable, 5);
  });

  it("does not allow booking or cancellation after the event starts", async () => {
    const event = await createEvent();
    const token = await authToken("late@example.com");
    const booking = await request(app)
      .post(`/api/events/${event.id}/book`)
      .set("Authorization", `Bearer ${token}`)
      .send({ tickets: 1 });
    assert.equal(booking.status, 201);

    database.prepare("UPDATE events SET date_time = ? WHERE id = ?")
      .run(new Date(Date.now() - 60_000).toISOString(), event.id);

    const cancellation = await request(app)
      .post(`/api/bookings/${booking.body.booking.id}/cancel`)
      .set("Authorization", `Bearer ${token}`);
    assert.equal(cancellation.status, 409);

    const pastEvent = await createEvent({
      dateTime: new Date(Date.now() - 60_000).toISOString()
    });
    const pastBooking = await request(app)
      .post(`/api/events/${pastEvent.id}/book`)
      .set("Authorization", `Bearer ${token}`)
      .send({ tickets: 1 });
    assert.equal(pastBooking.status, 409);
  });

  it("seeds demo events once and leaves existing event data untouched", async () => {
    assert.equal(seedSampleEvents(database), 5);
    assert.equal(seedSampleEvents(database), 0);
    const result = await request(app).get("/api/events");
    assert.equal(result.body.events.length, 5);
  });
});
