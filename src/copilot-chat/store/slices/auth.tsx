import { StateCreator } from "zustand";
import { Notice } from "obsidian";
import CopilotPlugin from "../../../main";
import { CopilotChatSettings } from "../../../settings/CopilotPluginSettingTab";
import SecureCredentialManager from "../../../helpers/SecureCredentialManager";
import {
	fetchDeviceCode,
	fetchPAT,
	DeviceCodeResponse,
	PATResponse,
} from "../../api";
import Logger from "../../../helpers/Logger";

export interface AuthSlice {
	deviceCode: CopilotChatSettings["deviceCode"];
	pat: CopilotChatSettings["pat"];
	isAuthenticated: boolean;
	isLoadingDeviceCode: boolean;
	isLoadingPAT: boolean;
	deviceCodeData: DeviceCodeResponse | null;
	storageInfo: { method: string; secure: boolean } | null;

	initAuthService: (plugin: CopilotPlugin) => void;
	checkAndRefreshToken: (plugin: CopilotPlugin) => Promise<string | null>;

	setDeviceCode: (plugin: CopilotPlugin, code: string) => void;
	setPAT: (plugin: CopilotPlugin, pat: string) => void;

	fetchDeviceCode: (
		plugin: CopilotPlugin,
	) => Promise<DeviceCodeResponse | null>;
	fetchPAT: (
		plugin: CopilotPlugin,
		deviceCode: string,
	) => Promise<PATResponse | null>;

	reset: (plugin: CopilotPlugin) => void;
	migrateCredentialsToSecureStorage: (
		plugin: CopilotPlugin,
	) => Promise<boolean>;
	loadCredentialsFromSecureStorage: (plugin: CopilotPlugin) => Promise<void>;
}

const defaultChatSettings: CopilotChatSettings = {
	deviceCode: null,
	pat: null,
};

export const createAuthSlice: StateCreator<AuthSlice> = (set, get) => ({
	deviceCode: null,
	pat: null,
	isAuthenticated: false,
	isLoadingDeviceCode: false,
	isLoadingPAT: false,
	deviceCodeData: null,
	storageInfo: null,

	initAuthService: async (plugin: CopilotPlugin) => {
		const secureManager = SecureCredentialManager.getInstance();

		set({
			storageInfo: secureManager.getStorageInfo(),
		});

		const chatSettings =
			plugin.settings.chatSettings || defaultChatSettings;

		// Check if we need to migrate from plain text to secure storage
		const hasPlainTextCredentials = !!(
			chatSettings.deviceCode || chatSettings.pat
		);

		const hasSecureCredentials = await secureManager.hasCredentials(
			plugin.app,
		);

		if (hasPlainTextCredentials && !hasSecureCredentials) {
			Logger.getInstance().log(
				"[AuthSlice] Detected plain text credentials, initiating migration...",
			);
			const migrationSuccess =
				await get().migrateCredentialsToSecureStorage(plugin);

			if (migrationSuccess) {
				if (plugin.settings.chatSettings) {
					plugin.settings.chatSettings.deviceCode = null;
					plugin.settings.chatSettings.pat = null;
					await plugin.saveData(plugin.settings);
				}
			}
		}

		await get().loadCredentialsFromSecureStorage(plugin);

		const { pat } = get();
		set({ isAuthenticated: !!pat });
	},

	checkAndRefreshToken: async (plugin: CopilotPlugin) => {
		const { pat } = get();
		if (!pat) {
			Logger.getInstance().error(
				"Cannot authenticate: No PAT available",
			);
			return null;
		}
		return pat;
	},

	setDeviceCode: async (plugin: CopilotPlugin, code: string) => {
		Logger.getInstance().log(`setDeviceCode ${code}`);

		const secureManager = SecureCredentialManager.getInstance();
		const currentCredentials = (await secureManager.getCredentials(
			plugin.app,
		)) || {
			deviceCode: null,
			pat: null,
		};

		await secureManager.storeCredentials(
			{ ...currentCredentials, deviceCode: code },
			plugin.app,
		);
		set({ deviceCode: code });
	},

	setPAT: async (plugin: CopilotPlugin, pat: string) => {
		Logger.getInstance().log(`setPAT ${pat}`);

		const secureManager = SecureCredentialManager.getInstance();
		const currentCredentials = (await secureManager.getCredentials(
			plugin.app,
		)) || {
			deviceCode: null,
			pat: null,
		};

		await secureManager.storeCredentials(
			{ ...currentCredentials, pat },
			plugin.app,
		);
		set({ pat, isAuthenticated: true });
	},

	fetchDeviceCode: async (plugin: CopilotPlugin) => {
		set({ isLoadingDeviceCode: true });

		try {
			const data = await fetchDeviceCode();
			Logger.getInstance().log(
				`Device code data ${JSON.stringify(data)}`,
			);

			await get().setDeviceCode(plugin, data.device_code);
			set({ deviceCodeData: data });

			return data;
		} catch (error) {
			Logger.getInstance().error(`Error fetching device code: ${error}`);
			new Notice("Failed to fetch device code. Please try again.");
			throw error;
		} finally {
			set({ isLoadingDeviceCode: false });
		}
	},

	fetchPAT: async (plugin: CopilotPlugin, deviceCode: string) => {
		set({ isLoadingPAT: true });

		try {
			const data = await fetchPAT(deviceCode);
			Logger.getInstance().log(`PAT data ${JSON.stringify(data)}`);

			await get().setPAT(plugin, data.access_token);

			return data;
		} catch (error) {
			Logger.getInstance().error(`Error fetching PAT: ${error}`);
			new Notice("Failed to fetch PAT. Please try again.");
			throw error;
		} finally {
			set({ isLoadingPAT: false });
		}
	},

	reset: async (plugin: CopilotPlugin) => {
		Logger.getInstance().log("reset");

		const secureManager = SecureCredentialManager.getInstance();
		await secureManager.deleteCredentials(plugin.app);

		set({
			deviceCode: null,
			pat: null,
			isAuthenticated: false,
			deviceCodeData: null,
		});

		if (!plugin.settings.chatSettings) {
			plugin.settings.chatSettings = { ...defaultChatSettings };
		} else {
			plugin.settings.chatSettings.deviceCode = null;
			plugin.settings.chatSettings.pat = null;
		}
		await plugin.saveData(plugin.settings);
	},

	migrateCredentialsToSecureStorage: async (plugin: CopilotPlugin) => {
		const secureManager = SecureCredentialManager.getInstance();
		const chatSettings =
			plugin.settings.chatSettings || defaultChatSettings;

		const credentialsToMigrate = {
			deviceCode: chatSettings.deviceCode,
			pat: chatSettings.pat,
		};

		return await secureManager.migrateFromPlainText(credentialsToMigrate);
	},

	loadCredentialsFromSecureStorage: async (plugin: CopilotPlugin) => {
		const secureManager = SecureCredentialManager.getInstance();
		const credentials = await secureManager.getCredentials(plugin.app);

		if (credentials) {
			set({
				deviceCode: credentials.deviceCode,
				pat: credentials.pat,
				isAuthenticated: !!credentials.pat,
			});
		}
	},
});
