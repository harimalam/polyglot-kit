import {
	type ArgumentsHost,
	Catch,
	HttpException,
	InternalServerErrorException,
	Logger,
} from "@nestjs/common";
import { BaseExceptionFilter } from "@nestjs/core";

/**
 * Nest already answers `{ statusCode, message, error }` for every HttpException. This makes the
 * same body true for anything else that is thrown: the client gets a generic 500 and never the
 * error's message or stack, which go to the log instead.
 */
@Catch()
export class AllExceptionsFilter extends BaseExceptionFilter {
	private readonly logger = new Logger("Exceptions");

	override catch(exception: unknown, host: ArgumentsHost) {
		if (exception instanceof HttpException) {
			return super.catch(exception, host);
		}
		this.logger.error(
			exception instanceof Error
				? (exception.stack ?? exception.message)
				: String(exception),
		);
		super.catch(
			new InternalServerErrorException("Internal server error"),
			host,
		);
	}
}
