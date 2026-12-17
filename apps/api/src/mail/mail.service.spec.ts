import { ServiceUnavailableException } from "@nestjs/common";
import { MailService, ResendProvider, SmtpProvider } from "./mail.module.js";

const message = { to: "a@example.test", subject: "Hi", text: "Hello" };

describe("MailService", () => {
	it("refuses clearly when no provider is configured", async () => {
		const mail = new MailService(null, undefined);
		expect(mail.enabled).toBe(false);
		await expect(mail.send(message)).rejects.toBeInstanceOf(
			ServiceUnavailableException,
		);
	});

	it("adds the configured sender and requires a body", async () => {
		const provider = { send: vi.fn(async () => undefined) };
		const mail = new MailService(provider, "App <noreply@example.test>");
		await mail.send(message);
		expect(provider.send).toHaveBeenCalledWith({
			...message,
			from: "App <noreply@example.test>",
		});
		await expect(
			mail.send({ to: "a@example.test", subject: "x" }),
		).rejects.toThrow(/text or html/);
	});
});

describe("providers", () => {
	it("SMTP hands the message to the transport", async () => {
		const transport = { sendMail: vi.fn(async () => ({})) };
		await new SmtpProvider(transport as never).send({
			...message,
			from: "f@x.test",
		});
		expect(transport.sendMail).toHaveBeenCalledWith({
			...message,
			from: "f@x.test",
		});
	});

	it("Resend posts JSON with a bearer key and fails on a non-2xx answer", async () => {
		const ok = vi.fn(async () => new Response("{}", { status: 200 }));
		await new ResendProvider("re_key", ok as never).send({
			...message,
			from: "f@x.test",
		});
		const [url, init] = ok.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe("https://api.resend.com/emails");
		expect((init.headers as Record<string, string>).authorization).toBe(
			"Bearer re_key",
		);
		expect(JSON.parse(String(init.body))).toMatchObject({
			subject: "Hi",
			from: "f@x.test",
		});

		const bad = vi.fn(async () => new Response("no", { status: 422 }));
		await expect(
			new ResendProvider("k", bad as never).send({ ...message, from: "f" }),
		).rejects.toThrow(/422/);
	});
});
