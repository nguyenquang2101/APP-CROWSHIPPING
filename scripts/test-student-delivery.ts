// Run with node --import tsx --test scripts/test-student-delivery.ts
import assert from "node:assert/strict";
import { deliveryMailbox } from "../src/lib/delivery-mailbox";
import test from "node:test";
import { activeChatStatuses, deliveryMessageError } from "../src/lib/delivery-chat";
import { studentOrder } from "../src/lib/order-privacy";
import {
  hanoiDay,
  incomeBars,
  incomeKind,
  incomeRange,
  incomeSummary,
  type Entry,
} from "../src/lib/student-income";

const credit = (createdAt: string, kind: Entry["kind"] = "delivery"): Entry => ({
  id: createdAt,
  code: "UW-TEST",
  description: "",
  amountVnd: 10000,
  createdAt,
  kind,
});

test("A Vietnamese week runs from Monday to the following Monday, even across years", () => {
  const week = incomeRange("2027-01-03", "week");
  assert.equal(week.first, "2026-12-28");
  assert.equal(week.last, "2027-01-03");
  assert.equal(week.from.toISOString(), "2026-12-27T17:00:00.000Z");
  assert.equal(week.until.toISOString(), "2027-01-03T17:00:00.000Z");
  assert.equal(hanoiDay(week.until), week.next);
  assert.equal(incomeRange(week.next, "week").previous, week.first);
});

test("Calendar dates and month boundaries account for leap years", () => {
  assert.throws(() => incomeRange("2025-02-29", "month"));
  const month = incomeRange("2024-02-29", "month");
  assert.equal(month.next, "2024-03-01");
  const bars = incomeBars(
    [credit("2024-02-29T16:59:59.999Z"), credit(month.until.toISOString())],
    "month",
    month.first,
  );
  assert.equal(bars.length, 5);
  assert.equal(bars.at(-1)?.total, 10000);
});

test("Daily buckets include midnight, exclude the following midnight and preserve all credits", () => {
  const entries = [
    credit("2026-12-13T16:59:59Z"),
    credit("2026-12-13T17:00:00Z"),
    credit("2026-12-13T21:00:00Z"),
    credit("2026-12-14T16:59:59Z"),
    credit("2026-12-14T17:00:00Z"),
  ];
  const bars = incomeBars(entries, "day", "2026-12-14");
  assert.deepEqual(
    bars.map((bar) => bar.total),
    [10000, 10000, 0, 0, 0, 10000],
  );
});

test("The same order can earn several credits without inflating the order count", () => {
  const entries = Array.from({ length: 30 }, (_, i) => credit(new Date(i * 1000).toISOString()));
  entries.push(credit("2026-12-14T08:00:00Z", "bonus"), credit("2026-12-14T09:00:00Z", "stipend"));
  assert.deepEqual(incomeSummary(entries), {
    count: 1,
    delivery: 300000,
    bonus: 10000,
    stipend: 10000,
    total: 320000,
  });
  assert.equal(incomeKind("STUDENT_REWARD", "Thưởng nóng Chuỗi 10 chuyến"), "bonus");
  assert.equal(incomeKind("REFERRAL_BONUS", ""), "bonus");
  assert.equal(incomeKind("WAIT_STIPEND", ""), "stipend");
  assert.equal(incomeSummary([]).total, 0);
});

test("A student never receives the customer chat credential in an order payload", () => {
  const order = {
    id: "order",
    otpPickup: "pickup",
    recipientPickupToken: "secret",
    recipientPhone: "0000000000",
    recipientPhoneMasked: "000***0000",
    recipientPhoneLast4: "0000",
    recipientOtp: "recipient",
    legs: [],
  };
  assert.deepEqual(studentOrder(order), { id: "order" });
  assert.deepEqual(studentOrder(order, true), { id: "order", otpPickup: "pickup" });
  for (const status of ["COMPLETED", "DROPPED_OFF_DEST", "CANCELLED", "DEPOSITED_ORIGIN"]) {
    assert.equal(activeChatStatuses.includes(status), false);
  }
});

test("Delivery chat accepts directions but rejects common contact and access codes", () => {
  assert.equal(deliveryMessageError("Mình tới ga Cát Linh khoảng 17:30 nhé."), null);
  for (const value of [
    "  ",
    "a".repeat(501),
    "OTP 1234",
    "09 12 34 56 78",
    "１２３４５６",
    "123\u200b456",
    "name@example.com",
    "https://example.com",
  ])
    assert.ok(deliveryMessageError(value));
});

test("A relay chat and unread count belong only to the currently assigned leg", () => {
  const order = {
    id: "order",
    status: "IN_TRANSIT",
    isRelay: true,
    studentId: null,
    matchedAt: new Date(0),
    privacyScrubbedAt: null,
    legs: [
      { id: "first", status: "COMPLETED", studentId: "a", legNumber: 1, matchedAt: new Date(0) },
      { id: "second", status: "MATCHED", studentId: "b", legNumber: 2, matchedAt: new Date(1) },
    ],
  };
  const mailbox = deliveryMailbox(order);
  assert.equal(mailbox?.scope.userId, "b");
  assert.equal(mailbox?.scope.orderId, "order");
  order.legs[1].matchedAt = new Date(2);
  assert.notEqual(deliveryMailbox(order)?.thread, mailbox?.thread);
  assert.equal(deliveryMailbox({ ...order, privacyScrubbedAt: new Date(3) }), null);
  order.legs[1].status = "DROPPED_OFF_DEST";
  assert.equal(deliveryMailbox(order), null);
});
