import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { onRequest } from "../functions/api/[[path]].js";

class MemoryDB {
  people = [];
  gifts = [];
  claims = [];

  prepare(sql) {
    const statement = {
      sql,
      values: [],
      bind: (...values) => {
        statement.values = values;
        return statement;
      },
      first: async () => {
        if (sql.includes("FROM people WHERE edit_key_hash")) {
          const [editHash, editMatch, shareMatch] = statement.values;
          const row = this.people.find(person => person.edit_key_hash === editMatch || person.share_key_hash === shareMatch);
          return row ? { id: row.id, name: row.name, can_edit: row.edit_key_hash === editHash ? 1 : 0 } : null;
        }
        return null;
      },
      all: async () => {
        let gifts = this.gifts;
        if (sql.includes("WHERE g.person_id IS NULL")) gifts = gifts.filter(gift => gift.person_id == null);
        if (sql.includes("WHERE g.person_id=?")) gifts = gifts.filter(gift => gift.person_id === statement.values[0]);
        const results = gifts.map(gift => {
          const claim = this.claims.find(item => item.item_id === gift.id);
          return sql.includes("c.item_id IS NOT NULL")
            ? { ...gift, purchased: Boolean(claim), buyer_name: claim?.buyer_name || null }
            : { ...gift };
        });
        return { results };
      },
      run: async () => {
        const values = statement.values;
        if (sql.startsWith("INSERT INTO people")) {
          this.people.push({ id: values[0], name: values[1], edit_key_hash: values[2], share_key_hash: values[3] });
        } else if (sql.startsWith("INSERT INTO gifts")) {
          const owned = sql.includes("id,person_id,name");
          this.gifts.push(owned
            ? { id: values[0], person_id: values[1], name: values[2], product_url: values[3], image_url: values[4], price: values[5], priority: values[6], notes: values[7] }
            : { id: values[0], person_id: null, name: values[1], product_url: values[2], image_url: values[3], price: values[4], priority: values[5], notes: values[6] });
        } else if (sql.startsWith("UPDATE gifts SET")) {
          const owner = sql.includes("person_id=?") ? values[7] : null;
          const id = values[6];
          const gift = this.gifts.find(item => item.id === id && item.person_id === owner);
          if (gift) Object.assign(gift, { name: values[0], product_url: values[1], image_url: values[2], price: values[3], priority: values[4], notes: values[5] });
        } else if (sql.startsWith("INSERT INTO claims")) {
          const owner = sql.includes("person_id=?") ? values[3] : null;
          const gift = this.gifts.find(item => item.id === values[2] && item.person_id === owner);
          if (gift && !this.claims.some(item => item.item_id === gift.id)) {
            this.claims.push({ item_id: gift.id, buyer_name: values[0], receipt: values[1] });
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        } else if (sql.startsWith("DELETE FROM claims")) {
          const index = this.claims.findIndex(item => item.item_id === values[0] && item.receipt === values[1]);
          const gift = this.gifts.find(item => item.id === values[0]);
          const allowed = sql.includes("person_id IS NULL") ? gift?.person_id == null : gift?.person_id === values[2];
          if (index >= 0 && allowed) {
            this.claims.splice(index, 1);
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        } else if (sql.startsWith("DELETE FROM gifts")) {
          const owner = sql.includes("person_id=?") ? values[1] : null;
          const index = this.gifts.findIndex(item => item.id === values[0] && item.person_id === owner);
          if (index >= 0) this.gifts.splice(index, 1);
        }
        return { meta: { changes: 0 } };
      },
    };
    return statement;
  }

  async batch(statements) {
    return Promise.all(statements.map(statement => statement.run()));
  }
}

const env = () => ({ DB: new MemoryDB(), ADMIN_KEY: "existing-admin-key", FAMILY_KEY: "existing-family-key" });
async function call(context, path, { method = "GET", key = "", body } = {}) {
  const request = new Request(`https://wishlist.test/api/${path}`, {
    method,
    headers: {
      ...(key ? { Authorization: `Bearer ${key}` } : {}),
      ...(body === undefined ? {} : { Origin: "https://wishlist.test", "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const response = await onRequest({ request, env: context, params: { path: path.split("/") } });
  return { response, body: await response.json() };
}
const item = name => ({ name, product_url: "https://shop.example/item", price: 2500 });

test("legacy admin and family links remain restricted to the original list", async () => {
  const context = env();
  context.DB.gifts.push({ id: "legacy", person_id: null, ...item("Existing gift") });
  const added = await call(context, "admin/items", { method: "POST", key: context.ADMIN_KEY, body: item("Another gift") });
  assert.equal(added.response.status, 200);
  const adminItems = await call(context, "admin/items", { key: context.ADMIN_KEY });
  assert.deepEqual(adminItems.body.items.map(gift => gift.name), ["Existing gift", "Another gift"]);
  const familyItems = await call(context, "items", { key: context.FAMILY_KEY });
  assert.deepEqual(familyItems.body.items.map(gift => gift.name), ["Existing gift", "Another gift"]);
  assert.equal((await call(context, "admin/share", { key: context.ADMIN_KEY })).body.key, context.FAMILY_KEY);
  assert.equal((await call(context, "admin/items", { key: context.FAMILY_KEY })).response.status, 401);
  await call(context, "admin/items", { method: "PUT", key: context.ADMIN_KEY, body: { ...item("Updated legacy gift"), id: "legacy" } });
  assert.equal(context.DB.gifts.find(gift => gift.id === "legacy").name, "Updated legacy gift");
  await call(context, "admin/items", { method: "DELETE", key: context.ADMIN_KEY, body: { id: "legacy" } });
  assert.equal(context.DB.gifts.some(gift => gift.id === "legacy"), false);
});

test("new edit and family keys are independent and cannot access existing lists", async () => {
  const context = env();
  context.DB.gifts.push({ id: "legacy", person_id: null, ...item("Existing gift") });
  const created = await call(context, "people", { method: "POST", body: { name: "  Alex  " } });
  assert.equal(created.response.status, 200);
  assert.equal(created.body.edit_key.length, 64);
  assert.equal(created.body.share_key.length, 64);
  assert.notEqual(created.body.edit_key, created.body.share_key);
  assert.equal(context.DB.people[0].name, "Alex");
  assert.equal(context.DB.people[0].edit_key_hash.includes(created.body.edit_key), false);
  assert.equal(context.DB.people[0].share_key_hash.includes(created.body.share_key), false);

  const addGift = await call(context, "person/items", { method: "POST", key: created.body.edit_key, body: item("Alex gift") });
  assert.equal(addGift.response.status, 200);
  const ownEditView = await call(context, "person/items", { key: created.body.edit_key });
  assert.equal(ownEditView.body.role, "edit");
  assert.deepEqual(ownEditView.body.items.map(gift => gift.name), ["Alex gift"]);
  const ownFamilyView = await call(context, "person/items", { key: created.body.share_key });
  assert.equal(ownFamilyView.body.role, "view");
  assert.deepEqual(ownFamilyView.body.items.map(gift => gift.name), ["Alex gift"]);

  const legacyView = await call(context, "items", { key: context.FAMILY_KEY });
  assert.deepEqual(legacyView.body.items.map(gift => gift.name), ["Existing gift"]);
  assert.equal((await call(context, "person/items", { key: context.FAMILY_KEY })).response.status, 401);
  assert.equal((await call(context, "person/items", { method: "POST", key: created.body.share_key, body: item("Intrusion") })).response.status, 403);
  assert.equal((await call(context, "admin/items", { method: "POST", key: created.body.edit_key, body: item("Intrusion") })).response.status, 401);
});

test("person list edits and claims are owner-scoped; legacy claim flow remains compatible", async () => {
  const context = env();
  const first = (await call(context, "people", { method: "POST", body: { name: "Alex" } })).body;
  const second = (await call(context, "people", { method: "POST", body: { name: "Sam" } })).body;
  await call(context, "person/items", { method: "POST", key: first.edit_key, body: item("Alex item") });
  await call(context, "person/items", { method: "POST", key: second.edit_key, body: item("Sam item") });
  const alexItem = context.DB.gifts.find(gift => gift.name === "Alex item");
  const samItem = context.DB.gifts.find(gift => gift.name === "Sam item");

  const editOther = await call(context, "person/items", { method: "PUT", key: first.edit_key, body: { ...item("Changed"), id: samItem.id } });
  assert.equal(editOther.response.status, 200);
  assert.equal(context.DB.gifts.find(gift => gift.id === samItem.id).name, "Sam item");
  const ownerClaim = await call(context, "person/claim", { method: "POST", key: first.share_key, body: { id: samItem.id, name: "Buyer" } });
  assert.equal(ownerClaim.response.status, 409);
  const ownClaim = await call(context, "person/claim", { method: "POST", key: first.share_key, body: { id: alexItem.id, name: "Buyer" } });
  assert.equal(ownClaim.response.status, 200);
  assert.equal((await call(context, "person/undo", { method: "POST", key: first.share_key, body: { id: alexItem.id, receipt: ownClaim.body.receipt } })).response.status, 200);

  context.DB.gifts.push({ id: "legacy", person_id: null, ...item("Legacy gift") });
  const legacyClaim = await call(context, "claim", { method: "POST", key: context.FAMILY_KEY, body: { id: "legacy", name: "Buyer" } });
  assert.equal(legacyClaim.response.status, 200);
  assert.equal((await call(context, "undo", { method: "POST", key: context.FAMILY_KEY, body: { id: "legacy", receipt: legacyClaim.body.receipt } })).response.status, 200);
});

test("new-list creation validates names and requires a same-origin request", async () => {
  const context = env();
  for (const name of ["", "  ", "x".repeat(81), "bad\u0000name"]) {
    const result = await call(context, "people", { method: "POST", body: { name } });
    assert.equal(result.response.status, 400);
  }
  const request = new Request("https://wishlist.test/api/people", {
    method: "POST",
    headers: { Origin: "https://attacker.test", "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Alex" }),
  });
  const response = await onRequest({ request, env: context, params: { path: ["people"] } });
  assert.equal(response.status, 403);
  assert.equal(context.DB.people.length, 0);
});

test("homepage creates new lists and secret-bearing links suppress referrers", async () => {
  const [index, personPage, app, headers] = await Promise.all([
    readFile(new URL("../public/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/person/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/app.js", import.meta.url), "utf8"),
    readFile(new URL("../public/_headers", import.meta.url), "utf8"),
  ]);
  assert.match(index, /src="\/app\.js"/);
  assert.match(app, /else if\(!personPage&&!key\)homepage\(\)/);
  assert.match(app, /api\('people','POST'/);
  assert.match(personPage, /data-person="true"/);
  assert.match(index, /name="referrer" content="no-referrer"/);
  assert.match(personPage, /name="referrer" content="no-referrer"/);
  assert.match(headers, /Referrer-Policy: no-referrer/);
  assert.match(app, /a\.rel='noopener noreferrer'/);
});
