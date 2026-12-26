import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isJunkTitle, isPrimaryAuthor, keepCandidate, resolveLanguage } from "./catalog-filter";
import { normalizeTitle, workKey } from "./normalize";

describe("catalog filters", () => {
  it("drops retail, bundle, and study junk", () => {
    for (const title of [
      "The Martian Floor Display",
      "Happy Place W/ RISER",
      "Emily Henry 3-Book Bundle",
      "Mistborn Boxed Set",
      "Project Hail Mary Coloring Book",
      "Summary of Funny Story by Emily Henry",
      "Beach Read / Book Lovers / Happy Place",
      "The Way of Kings Study Guide",
      "Andy Weir 3-in-1 Collection",
      "The Well of Ascension, Part 1",
      "White Sand, Tome 3",
    ]) {
      assert.equal(isJunkTitle(title), true, title);
    }
    assert.equal(isJunkTitle("Project Hail Mary"), false);
    assert.equal(isJunkTitle("The Last Days of Vic & Coco"), false);
    assert.equal(isJunkTitle("Circe -- Free Preview -- The First 3 Chapters"), true);
  });

  it("keeps English editions and flags translations", () => {
    assert.equal(resolveLanguage({ title: "Project Hail Mary", language: "en" }), "en");
    assert.equal(resolveLanguage({ title: "Elantris", language: "en", isbn: "9780765311788" }), "en");
    assert.notEqual(resolveLanguage({ title: "Marsovac", language: "en", isbn: "9788650526002" }), "en");
    assert.equal(resolveLanguage({ title: "A Liga da Lei", language: "en" }), "pt");
    assert.equal(resolveLanguage({ title: "I sette mariti di Evelyn Hugo" }), "it");
    assert.equal(resolveLanguage({ title: "Sterrenvlucht" }), "nl");
  });

  it("keeps only primary-author works", () => {
    assert.equal(isPrimaryAuthor(["Emily Henry"], "Emily Henry"), true);
    assert.equal(isPrimaryAuthor(["Brandon Sanderson", "Janci Patterson"], "Brandon Sanderson"), true);
    assert.equal(isPrimaryAuthor(["Easy Reads"], "Emily Henry"), false);
    assert.equal(isPrimaryAuthor(["Blake Crouch", "Andy Weir"], "Andy Weir"), false);
  });

  it("dedupes editions of the same work", () => {
    assert.equal(normalizeTitle("Great Big Beautiful Life: Reese's Book Club"), "great big beautiful life");
    assert.equal(
      workKey("Emily Henry", "Happy Place"),
      workKey("Emily Henry", "Happy Place: A Novel"),
    );
    assert.equal(
      workKey("Madeline Miller", "The Song of Achilles"),
      workKey("Madeline Miller", "The Song of Achilles Deluxe Edition"),
    );
  });

  it("rejects anthology-style credits", () => {
    assert.equal(
      keepCandidate(
        { title: "Forward", authors: ["Blake Crouch", "N. K. Jemisin", "Andy Weir"], source: "itunes" },
        "Andy Weir",
      ),
      false,
    );
  });
});
