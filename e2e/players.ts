import { test as base, expect, type Page } from "@playwright/test";

export { expect };

export class Player {
  constructor(readonly name: string, readonly page: Page) {}

  button(name: string | RegExp) {
    return this.page.getByRole("button", { name, exact: typeof name === "string" });
  }

  heading(name: string | RegExp) {
    return this.page.getByRole("heading", { name });
  }

  tap(name: string | RegExp) {
    return this.button(name).click();
  }

  /** Creates a lobby for a game and returns its code. */
  async create(game: "Truth Be Sold" | "Group Think" | "Sketchy Intel" | "Werewolf" | "Echo Chamber"): Promise<string> {
    await this.page.goto("/");
    const create = `Create ${game === "Echo Chamber" ? "an" : "a"} ${game} lobby`;
    // The start page shows three games at a time, so go through them until this one is picked.
    await expect(this.heading("Pick a game")).toBeVisible();
    while (!(await this.button(create).isVisible())) await this.tap("Next game");
    await this.page.getByLabel("Your name").fill(this.name);
    await this.tap(create);
    await expect(this.page).toHaveURL(/\/[A-Z]{4}$/);
    return new URL(this.page.url()).pathname.slice(1);
  }

  async joinByLink(code: string): Promise<void> {
    await this.page.goto(`/${code}`);
    await this.page.getByLabel("Your name").fill(this.name);
    await this.tap(`Join lobby ${code}`);
    await expect(this.page.getByText("Waiting for the host to start.")).toBeVisible();
  }

  async joinByCode(code: string): Promise<void> {
    await this.page.goto("/");
    await this.page.getByLabel("Your name").fill(this.name);
    await this.page.getByLabel("Or join a lobby with its code").fill(code.toLowerCase());
    await this.tap("Join");
    await expect(this.page.getByText("Waiting for the host to start.")).toBeVisible();
  }

  /** Fails if anything is wider than the screen, which on a phone means sideways scrolling. */
  async expectToFit(): Promise<void> {
    const extra = await this.page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(extra, `${this.name}'s page is too wide for the screen`).toBeLessThanOrEqual(0);
  }
}

/** `player(name)` opens the site as a new person, with their own browser storage. */
export const test = base.extend<{ player: (name: string) => Promise<Player> }>({
  player: async ({ browser }, use) => {
    const errors: string[] = [];
    const contexts: { close(): Promise<void> }[] = [];
    await use(async (name) => {
      const context = await browser.newContext();
      contexts.push(context);
      const page = await context.newPage();
      page.on("pageerror", (error) => errors.push(`${name}: ${error.message}`));
      return new Player(name, page);
    });
    await Promise.all(contexts.map((context) => context.close()));
    expect(errors, "errors on the page").toEqual([]);
  },
});
