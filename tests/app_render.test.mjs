import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

class Element {
  constructor(tagName) {
    this.tagName = tagName.toUpperCase();
    this.children = [];
    this.attributes = {};
  }

  append(...children) {
    this.children.push(...children);
  }

  replaceChildren(...children) {
    this.children = [...children];
  }

  setAttribute(name, value) {
    this.attributes[name] = value;
  }

  querySelector(selector) {
    for (const child of this.children) {
      if (selector === child.tagName.toLowerCase()) return child;
      const nested = child.querySelector(selector);
      if (nested) return nested;
    }
    return null;
  }
}

test("the public homepage renders its create-list form on initial load", async () => {
  const app = new Element("main");
  const document = {
    body: { dataset: {} },
    querySelector: selector => selector === "#app" ? app : null,
    createElement: tagName => new Element(tagName),
  };
  const requests = [];
  const context = {
    document,
    location: { hash: "", origin: "https://wishlist.example" },
    fetch: (...args) => requests.push(args),
    URL,
    Intl,
    Date,
    console,
  };
  const source = await readFile(new URL("../public/app.js", import.meta.url), "utf8");

  vm.runInNewContext(source, context);

  const heading = app.querySelector("h2");
  const input = app.querySelector("input");
  const form = app.querySelector("form");
  assert.equal(app.children.length, 2);
  assert.equal(app.children[1].tagName, "SECTION");
  assert.equal(heading.textContent, "Create your own Christmas list");
  assert.equal(input.name, "name");
  assert.equal(input.required, true);
  assert.equal(input.maxLength, 80);
  assert.equal(typeof form.onsubmit, "function");
  assert.equal(requests.length, 0);
});
