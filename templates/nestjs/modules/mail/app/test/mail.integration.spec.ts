import { ConfigModule } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { validateEnv } from "../src/config/env.js";
import { MailModule, MailService } from "../src/mail/mail.module.js";

/** Runs against the real service from compose.dev.yaml. Skipped unless INTEGRATION=1 (docs/api-modules.md). */
describe.skipIf(!process.env.INTEGRATION)("mail (integration)", () => {
	it("delivers through SMTP and Mailpit receives it", async () => {
		const moduleRef = await Test.createTestingModule({
			imports: [
				ConfigModule.forRoot({
					isGlobal: true,
					ignoreEnvFile: true,
					validate: validateEnv,
				}),
				MailModule,
			],
		}).compile();
		await moduleRef.init();
		const subject = `integration ${Date.now()}`;
		await moduleRef
			.get(MailService)
			.send({ to: "ada@example.test", subject, text: "hello" });
		const base = `http://127.0.0.1:${process.env.MAILPIT_UI_PORT ?? 8025}`;
		const found = await vi.waitFor(async () => {
			const list = (await (await fetch(`${base}/api/v1/messages`)).json()) as {
				messages: { Subject: string }[];
			};
			const hit = list.messages.find((m) => m.Subject === subject);
			if (!hit) throw new Error("not delivered yet");
			return hit;
		});
		expect(found.Subject).toBe(subject);
		await moduleRef.close();
	});
});
