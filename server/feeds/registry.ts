import { openRepo } from "../db/openDb.js";
import type { BankFeed, FeedRepository } from "./bankFeed.js";
import { simplefinFeed } from "./simplefinFeed.js";

let testFeed: BankFeed | null = null;

export function activeFeed(): BankFeed {
  return testFeed ?? simplefinFeed;
}

export function useFeedForTests(feed: BankFeed | null): void {
  testFeed = feed;
}

export function feedRepository(): FeedRepository {
  return openRepo();
}
