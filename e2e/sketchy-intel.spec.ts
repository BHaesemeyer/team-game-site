import { expect, test, type Player } from "./players";

/** Draws a line with the mouse, between points given as fractions of the page. */
async function draw(player: Player, ...points: [number, number][]): Promise<void> {
  const pad = player.page.getByRole("img", { name: "Your sketch" });
  await pad.scrollIntoViewIfNeeded();
  const box = (await pad.boundingBox())!;
  const at = ([x, y]: [number, number]) => [box.x + x * box.width, box.y + y * box.height] as const;
  await player.page.mouse.move(...at(points[0]!));
  await player.page.mouse.down();
  for (const point of points.slice(1)) await player.page.mouse.move(...at(point), { steps: 8 });
  await player.page.mouse.up();
}

/** How many strokes and fills the sketch in progress has. */
const strokeCount = (player: Player) =>
  player.page.evaluate(() => JSON.parse(sessionStorage.getItem("sketch-draft") ?? '{"strokes":[]}').strokes.length);

/** The color at a point of a sketch, given as fractions of the page. */
const colorAt = (player: Player, x: number, y: number) =>
  player.page.locator("canvas.sketch").first().evaluate((canvas, [fx, fy]) => {
    const { width, height } = canvas as HTMLCanvasElement;
    const data = (canvas as HTMLCanvasElement).getContext("2d")!.getImageData(fx! * width, fy! * height, 1, 1).data;
    return [...data.slice(0, 3)].join(",");
  }, [x, y]);

const PAPER = "255,250,240";

test("passes files along and opens them at the end", async ({ player }) => {
  const everyone = [await player("Ann"), await player("Bob"), await player("Cat"), await player("Dan")];
  const [ann, bob, cat, dan] = everyone as [Player, Player, Player, Player];

  await ann.page.goto("/");
  const code = await ann.create("Sketchy Intel");
  for (const p of [bob, cat, dan]) await p.joinByLink(code);
  await ann.tap("Start Sketchy Intel");

  for (const p of everyone) {
    await expect(p.heading("Choose what to draw")).toBeVisible();
    await p.expectToFit();
    await p.page.locator(".word").first().click();
  }

  // Turn 1: Ann tries the tools, and Bob refreshes halfway through his sketch.
  await expect(ann.page.getByText("Turn 1 of 4")).toBeVisible();
  await draw(ann, [0.2, 0.2], [0.8, 0.2], [0.8, 0.8], [0.2, 0.8], [0.2, 0.2]);
  await ann.page.getByRole("radio", { name: "Red" }).check();
  await ann.page.getByRole("radio", { name: "Thick" }).check();
  await draw(ann, [0.5, 0.5]);
  await expect.poll(() => strokeCount(ann)).toBe(2);
  await ann.tap("Clear");
  await expect.poll(() => strokeCount(ann)).toBe(0);
  await ann.tap("Undo");
  await expect.poll(() => strokeCount(ann)).toBe(2);
  await ann.expectToFit();
  await draw(bob, [0.1, 0.1], [0.9, 0.9]);
  await bob.page.reload();
  await expect.poll(() => colorAt(bob, 0.5, 0.5)).not.toBe(PAPER);
  await expect.poll(() => strokeCount(bob)).toBe(1);
  await ann.tap("Send it on");
  await expect(ann.page.getByText("Your sketch is in.")).toBeVisible();
  for (const p of [bob, cat, dan]) {
    if (p !== bob) await draw(p, [0.1, 0.5], [0.5, 0.1], [0.9, 0.5]);
    await p.tap("Send it on");
  }

  // Turn 2: guesses.
  for (const p of everyone) {
    await expect(p.heading("What is this?")).toBeVisible();
    await p.expectToFit();
    await p.page.getByLabel("Your best guess.").fill(`${p.name}'s guess`);
    await p.tap("Send it on");
  }

  // Turn 3: draw the guesses.
  for (const p of everyone) {
    await expect(p.page.getByText("Turn 3 of 4")).toBeVisible();
    await expect(p.heading(/'s guess$/)).toBeVisible();
    await draw(p, [0.3, 0.3], [0.7, 0.6]);
    await p.tap("Send it on");
  }

  // Turn 4: the host doesn't wait for Dan.
  for (const p of [ann, bob, cat]) {
    await expect(p.page.getByText("Turn 4 of 4")).toBeVisible();
    await p.page.getByLabel("Your best guess.").fill("a tent");
    await p.tap("Send it on");
  }
  await expect(dan.page.getByText("Everyone is waiting on you.")).toBeVisible();
  await ann.tap("Move on without the rest");

  await expect(bob.page.getByText("Case file 1 of 4")).toBeVisible();
  let starred = false;
  for (let taps = 0; taps < 20 && !(await ann.button("Back to the lobby").isVisible()); taps++) {
    const label = await ann.page.locator(".next-bar button").innerText();
    await ann.page.locator(".next-bar button").click();
    if (label === "Close the case") break;
    await expect(ann.page.locator(".next-bar button")).not.toHaveText(label);
    if (!starred && label === "Show the sketch") {
      const star = bob.page.locator(".star:enabled").first();
      if (await star.count()) {
        await star.click();
        await expect(star).toHaveAttribute("aria-pressed", "true");
        starred = true;
      }
    }
    await bob.expectToFit();
  }

  for (const p of everyone) {
    await expect(p.heading("0 of 4 files made it through intact")).toBeVisible();
    await expect(p.heading(/^Top sketch, by /)).toBeVisible();
    await p.expectToFit();
  }
  await ann.tap("Back to the lobby");
  await expect(cat.page.getByText("Waiting for the host to start.")).toBeVisible();
});

test("sends whatever is on the page when time runs out", async ({ player }) => {
  test.setTimeout(120_000);
  const everyone = [await player("Ann"), await player("Bob"), await player("Cat"), await player("Dan")];
  const [ann, bob, cat, dan] = everyone as [Player, Player, Player, Player];
  const code = await ann.create("Sketchy Intel");
  for (const p of [bob, cat, dan]) await p.joinByLink(code);
  await ann.page.getByLabel("Time to draw").selectOption("45");
  await expect(bob.page.getByText("45 seconds")).toBeVisible();
  await ann.tap("Start Sketchy Intel");
  for (const p of everyone) await p.page.locator(".word").first().click();
  await expect(bob.page.getByRole("timer")).toBeVisible();
  for (const p of [ann, bob, cat]) await draw(p, [0.2, 0.2], [0.8, 0.8]);
  // Dan draws nothing, so the player after Dan draws Dan's word instead of guessing.
  await expect(ann.page.getByText("Turn 2 of 4")).toBeVisible({ timeout: 60_000 });
  await expect(ann.page.getByText("0 of 4 done")).toBeVisible();
  let guessing = 0;
  for (const p of everyone) guessing += await p.heading("What is this?").count();
  expect(guessing).toBe(3);
});

test("draws with any color, the dropper, the paint bucket and a finger", async ({ player }, info) => {
  const everyone = [await player("Ann"), await player("Bob"), await player("Cat"), await player("Dan")];
  const [ann, bob, cat, dan] = everyone as [Player, Player, Player, Player];
  const code = await ann.create("Sketchy Intel");
  for (const p of [bob, cat, dan]) await p.joinByLink(code);
  await ann.tap("Start Sketchy Intel");
  for (const p of everyone) await p.page.locator(".word").first().click();
  await expect(ann.page.getByText("Turn 1 of 4")).toBeVisible();

  const tool = (name: string) => ann.page.getByRole("radio", { name }).check();
  const square: [number, number][] = [[0.2, 0.2], [0.8, 0.2], [0.8, 0.8], [0.2, 0.8], [0.2, 0.2]];
  if (info.project.name === "phone") {
    const pad = ann.page.getByRole("img", { name: "Your sketch" });
    await pad.scrollIntoViewIfNeeded();
    const scrolled = await ann.page.evaluate(() => scrollY);
    const box = (await pad.boundingBox())!;
    const touch = await ann.page.context().newCDPSession(ann.page);
    const at = ([x, y]: [number, number]) => [{ x: box.x + x * box.width, y: box.y + y * box.height }];
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(square[0]!) });
    for (const [i, to] of square.slice(1).entries()) {
      const from = square[i]!;
      for (let n = 1; n <= 8; n++) {
        const point: [number, number] = [from[0] + ((to[0] - from[0]) * n) / 8, from[1] + ((to[1] - from[1]) * n) / 8];
        await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(point) });
      }
    }
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    expect(await ann.page.evaluate(() => scrollY)).toBe(scrolled);
  } else {
    await draw(ann, ...square);
  }
  await expect.poll(() => strokeCount(ann)).toBe(1);

  await ann.page.getByLabel("Any color").fill("#12abef");
  await tool("Paint bucket");
  await draw(ann, [0.5, 0.5]);
  await expect.poll(() => colorAt(ann, 0.5, 0.5)).toBe("18,171,239");
  expect(await colorAt(ann, 0.1, 0.1)).toBe(PAPER);

  // Black, then the dropper brings the blue back, along with the bucket.
  await ann.page.getByRole("radio", { name: "Black" }).check();
  await tool("Dropper");
  await draw(ann, [0.5, 0.5]);
  await expect(ann.page.getByLabel("Any color")).toHaveValue("#12abef");
  await expect(ann.page.getByRole("radio", { name: "Paint bucket" })).toBeChecked();
  await draw(ann, [0.1, 0.1]);
  await expect.poll(() => colorAt(ann, 0.1, 0.1)).toBe("18,171,239");
  await ann.tap("Undo");
  await expect.poll(() => colorAt(ann, 0.1, 0.1)).toBe(PAPER);
  await tool("Eraser");
  await ann.page.getByRole("radio", { name: "Thick" }).check();
  await draw(ann, [0.5, 0.5], [0.6, 0.5]);
  await expect.poll(() => colorAt(ann, 0.5, 0.5)).toBe(PAPER);
  await tool("Pen");
  await ann.expectToFit();

  const sent = await ann.page.locator("canvas.sketch").evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  await ann.tap("Send it on");
  for (const p of [bob, cat, dan]) {
    await draw(p, [0.1, 0.5], [0.9, 0.5]);
    await p.tap("Send it on");
  }
  // Someone else now has exactly the picture Ann drew.
  await expect(bob.heading("What is this?")).toBeVisible();
  const seen: string[] = [];
  for (const p of everyone) seen.push(await p.page.locator("canvas.sketch").evaluate((c) => (c as HTMLCanvasElement).toDataURL()));
  expect(seen).toContain(sent);
});
