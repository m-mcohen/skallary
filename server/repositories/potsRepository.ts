import { potsStore, type PotsStore } from "../../src/data/pots.store.js";
import { openRepo } from "../db/openDb.js";

export type PotsRepository = PotsStore;

export function potsRepository(): PotsRepository {
  return potsStore(openRepo().connection());
}
