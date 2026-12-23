import { oc } from "@orpc/contract";
import { z } from "zod";

const member = oc.errors({ FORBIDDEN: {}, NEEDS_ONBOARDING: { status: 409 } });
const endpoint = z.string().min(1).max(2048);
const result = z.object({ ok: z.literal(true) });

export const pushContract = {
  status: member
    .input(z.strictObject({ endpoint: endpoint.nullable() }))
    .output(z.object({ publicKey: z.string().nullable(), enabled: z.boolean() })),
  subscribe: member
    .input(z.strictObject({
      endpoint,
      keys: z.strictObject({
        p256dh: z.string().regex(/^[\w-]{87}$/),
        auth: z.string().regex(/^[\w-]{22}$/),
      }),
    }))
    .errors({ INVALID_INPUT: { status: 400 }, UNAVAILABLE: { status: 503 } })
    .output(result),
  unsubscribe: member.input(z.strictObject({})).output(result),
  // 相手に既読情報は返さない。自分宛ての再通知を取り消すだけ。
  seen: member.input(z.strictObject({ postId: z.uuid() })).output(result),
};
