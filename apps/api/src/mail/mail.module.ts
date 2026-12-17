import {
	Inject,
	Injectable,
	Module,
	ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import nodemailer, { type Transporter } from "nodemailer";
import { type Env, readSecret } from "../config/env.js";

export interface MailMessage {
	to: string | string[];
	subject: string;
	text?: string;
	html?: string;
}

/** A way to deliver mail. Add a provider by implementing this and choosing it in the module. */
export interface MailProvider {
	send(message: MailMessage & { from: string }): Promise<void>;
}

export const MAIL_PROVIDER = Symbol("MAIL_PROVIDER");
export const MAIL_FROM = Symbol("MAIL_FROM");

/** SMTP through nodemailer. In development this is Mailpit (`pnpm infra:dev`, UI on :8025). */
export class SmtpProvider implements MailProvider {
	constructor(private readonly transport: Transporter) {}
	async send(message: MailMessage & { from: string }) {
		await this.transport.sendMail(message);
	}
}

/** Resend over its HTTP API (no SDK needed). */
export class ResendProvider implements MailProvider {
	constructor(
		private readonly apiKey: string,
		private readonly fetchImpl: typeof fetch = fetch,
	) {}
	async send(message: MailMessage & { from: string }) {
		const response = await this.fetchImpl("https://api.resend.com/emails", {
			method: "POST",
			headers: {
				authorization: `Bearer ${this.apiKey}`,
				"content-type": "application/json",
			},
			body: JSON.stringify(message),
		});
		if (!response.ok) {
			throw new Error(`Resend rejected the message: HTTP ${response.status}`);
		}
	}
}

@Injectable()
export class MailService {
	constructor(
		@Inject(MAIL_PROVIDER) private readonly provider: MailProvider | null,
		@Inject(MAIL_FROM) private readonly from: string | undefined,
	) {}

	get enabled() {
		return this.provider !== null;
	}

	async send(message: MailMessage): Promise<void> {
		if (!this.provider || !this.from) {
			throw new ServiceUnavailableException(
				"Mail is not configured (set MAIL_PROVIDER and MAIL_FROM)",
			);
		}
		if (!message.text && !message.html) {
			throw new Error("A mail needs text or html");
		}
		await this.provider.send({ ...message, from: this.from });
	}
}

export function createMailProvider(
	config: ConfigService<Env, true>,
): MailProvider | null {
	const kind = config.get("MAIL_PROVIDER");
	if (kind === "smtp") {
		const user = config.get("SMTP_USER");
		const pass = readSecret(
			config.get("SMTP_PASSWORD"),
			config.get("SMTP_PASSWORD_FILE"),
		);
		return new SmtpProvider(
			nodemailer.createTransport({
				host: config.get("SMTP_HOST") ?? "127.0.0.1",
				port: config.get("SMTP_PORT"),
				secure: config.get("SMTP_SECURE"),
				auth: user && pass ? { user, pass } : undefined,
			}),
		);
	}
	if (kind === "resend") {
		const key = readSecret(
			config.get("RESEND_API_KEY"),
			config.get("RESEND_API_KEY_FILE"),
		);
		if (!key) throw new Error("MAIL_PROVIDER=resend needs RESEND_API_KEY");
		return new ResendProvider(key);
	}
	return null;
}

@Module({
	providers: [
		{
			provide: MAIL_PROVIDER,
			inject: [ConfigService],
			useFactory: createMailProvider,
		},
		{
			provide: MAIL_FROM,
			inject: [ConfigService],
			useFactory: (config: ConfigService<Env, true>) => config.get("MAIL_FROM"),
		},
		MailService,
	],
	exports: [MailService],
})
export class MailModule {}
