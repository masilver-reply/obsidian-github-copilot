import { CopilotClient, CopilotSession } from "@github/copilot-sdk";
import { execSync } from "child_process";
import { existsSync } from "fs";
import { Notice } from "obsidian";
import Logger from "../../helpers/Logger";

class SDKService {
	private static instance: SDKService;
	private client: CopilotClient | null = null;
	private clientPat: string | null = null;
	private sessions = new Map<string, CopilotSession>();
	private resolvedCliPath: string | null = null;

	private constructor() {}

	public static getInstance(): SDKService {
		if (!SDKService.instance) {
			SDKService.instance = new SDKService();
		}
		return SDKService.instance;
	}

	private resolveCLIPath(): string | null {
		if (this.resolvedCliPath) return this.resolvedCliPath;

		try {
			const cmd =
				process.platform === "win32"
					? "where copilot"
					: "which copilot";
			const result = execSync(cmd, {
				encoding: "utf8",
				timeout: 5000,
			}).trim();
			const firstPath = result.split(/[\r\n]/)[0].trim();
			if (firstPath && existsSync(firstPath)) {
				this.resolvedCliPath = firstPath;
				Logger.getInstance().log(
					`[SDKService] Resolved copilot CLI path: ${firstPath}`,
				);
				return firstPath;
			}
		} catch (error) {
			Logger.getInstance().error(
				`[SDKService] Failed to resolve copilot CLI path: ${error}`,
			);
		}

		return null;
	}

	private async ensureClient(pat: string): Promise<CopilotClient | null> {
		if (this.client && this.clientPat === pat) {
			return this.client;
		}

		if (this.client) {
			await this.stop();
		}

		const cliPath = this.resolveCLIPath();
		if (!cliPath) {
			new Notice(
				"[GitHub Copilot] Copilot CLI not found. Please install the GitHub Copilot CLI and ensure it is available in your PATH.",
			);
			return null;
		}

		this.client = new CopilotClient({
			cliPath,
			githubToken: pat,
			useLoggedInUser: false,
		});

		try {
			await this.client.start();
			this.clientPat = pat;
			return this.client;
		} catch (error) {
			Logger.getInstance().error(
				`[SDKService] Failed to start Copilot client: ${error}`,
			);
			new Notice(
				"[GitHub Copilot] Failed to connect to Copilot CLI. Please check your installation.",
			);
			this.client = null;
			return null;
		}
	}

	public async sendMessage(
		pat: string,
		conversationId: string,
		prompt: string,
		model: string,
		systemPrompt?: string,
	): Promise<{ content: string; id: string } | null> {
		const client = await this.ensureClient(pat);
		if (!client) return null;

		if (!this.sessions.has(conversationId)) {
			try {
				const session = await client.createSession({
					model,
					systemMessage: systemPrompt
						? { content: systemPrompt }
						: undefined,
					infiniteSessions: { enabled: false },
				});
				this.sessions.set(conversationId, session);
			} catch (error) {
				Logger.getInstance().error(
					`[SDKService] Failed to create session: ${error}`,
				);
				return null;
			}
		}

		const session = this.sessions.get(conversationId)!;

		try {
			const response = await session.sendAndWait({ prompt });
			return {
				content: response?.data?.content ?? "",
				id: Date.now().toString(),
			};
		} catch (error) {
			Logger.getInstance().error(
				`[SDKService] Failed to send message: ${error}`,
			);
			await session.destroy().catch(() => {});
			this.sessions.delete(conversationId);
			return null;
		}
	}

	public async destroySession(conversationId: string): Promise<void> {
		const session = this.sessions.get(conversationId);
		if (session) {
			await session.destroy().catch(() => {});
			this.sessions.delete(conversationId);
		}
	}

	public async stop(): Promise<void> {
		for (const session of this.sessions.values()) {
			await session.destroy().catch(() => {});
		}
		this.sessions.clear();

		if (this.client) {
			await this.client.stop().catch(() => {});
			this.client = null;
			this.clientPat = null;
		}
	}
}

export default SDKService;
