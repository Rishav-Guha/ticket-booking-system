import { randomUUID } from "node:crypto";
import Database from "better-sqlite3";

const sampleEvents = [
  {
    eventCode: "GATH-LIVE-01",
    name: "Midnight in Motion",
    venue: "The Grand Pavilion",
    category: "concert",
    daysFromNow: 8,
    ticketPrice: 899,
    seatsAvailable: 84
  },
  {
    eventCode: "GATH-TALK-02",
    name: "Ideas After Hours",
    venue: "Studio One, Arts District",
    category: "conference",
    daysFromNow: 13,
    ticketPrice: 1299,
    seatsAvailable: 120
  },
  {
    eventCode: "GATH-PLAY-03",
    name: "The Last Great Comeback",
    venue: "Riverfront Arena",
    category: "sports",
    daysFromNow: 19,
    ticketPrice: 650,
    seatsAvailable: 56
  },
  {
    eventCode: "GATH-STAGE-04",
    name: "A Little More Wonder",
    venue: "The Foundry Theatre",
    category: "theatre",
    daysFromNow: 26,
    ticketPrice: 1100,
    seatsAvailable: 42
  },
  {
    eventCode: "GATH-SOUND-05",
    name: "Sunset Sessions",
    venue: "Rooftop Garden",
    category: "concert",
    daysFromNow: 34,
    ticketPrice: 499,
    seatsAvailable: 150
  }
];

export function seedSampleEvents(database: Database.Database): number {
  const { count } = database.prepare("SELECT COUNT(*) AS count FROM events")
    .get() as { count: number };
  if (count > 0) return 0;

  const insert = database.prepare(`
    INSERT INTO events (id, event_code, name, venue, category, date_time, ticket_price, seats_available)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const seed = database.transaction(() => {
    for (const event of sampleEvents) {
      const dateTime = new Date(Date.now() + event.daysFromNow * 86_400_000);
      dateTime.setUTCHours(19, 0, 0, 0);
      insert.run(
        randomUUID(),
        event.eventCode,
        event.name,
        event.venue,
        event.category,
        dateTime.toISOString(),
        event.ticketPrice,
        event.seatsAvailable
      );
    }
  });
  seed.immediate();
  return sampleEvents.length;
}
