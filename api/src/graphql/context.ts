import type { MercuriusContext } from "mercurius";
import type { DrivesRepository } from "../drives/repository.js";
import type { ItemsRepository } from "../items/repository.js";
import type { LinksRepository } from "../links/repository.js";
import type { SharesRepository } from "../shares/repository.js";
import type { UsersRepository } from "../users/repository.js";

export interface Repos {
  drives: DrivesRepository;
  items: ItemsRepository;
  shares: SharesRepository;
  links: LinksRepository;
  users: UsersRepository;
}

export function repos(ctx: MercuriusContext): Repos {
  if (!ctx.repos) throw new Error("database not configured");
  return ctx.repos;
}
