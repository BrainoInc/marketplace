import { type PluginCapabilityContracts, type PluginCapabilityName } from "./capabilities.js";
import type { EmailSendCapability } from "./email-capability-contracts.js";
import type { ChatCompleteCapability, EmbeddingCapability } from "./model-capability-contracts.js";
import type { EventReceiveCapability, TeamChatConnectCapability, TeamChatSendCapability } from "./team-chat-capability-contracts.js";
import type { ConnectorRecord } from "./collection-listings.js";
export * from "./capabilities.js";
export * from "./collection-listings.js";
export * from "./email-capability-contracts.js";
export * from "./model-capability-contracts.js";
export * from "./team-chat-capability-contracts.js";
export declare const PLUGIN_PROTOCOL_VERSION: 2;
export type ConnectorFetcher = typeof fetch;
export declare class ConnectorError extends Error {
    readonly code: string;
    readonly status: number;
    constructor(message: string, code: string, status?: number);
}
export interface ConnectorSource {
    id: string;
    name: string;
    config?: Record<string, unknown>;
}
export interface ConnectorDocument {
    externalId: string;
    title: string;
    content: string;
    url: string;
    createdAt?: string;
    updatedAt: string;
    metadata?: Record<string, unknown>;
    /** What the document is, for a collection that keeps typed records. */
    record?: ConnectorRecord;
}
export interface SourcePullCapability {
    provider: string;
    collectionTemplate: string;
    verify(input: {
        credential: string;
        fetcher: ConnectorFetcher;
    }): Promise<ConnectorSource>;
    documents(input: {
        credential: string;
        source: ConnectorSource;
        fetcher: ConnectorFetcher;
    }): AsyncIterable<ConnectorDocument>;
}
/** Existing connector consumers use this name; it is the source.pull capability. */
export type ConnectorAdapter = SourcePullCapability;
export interface ScmRequestInput {
    method: "GET" | "POST";
    path: string;
    body?: Record<string, unknown>;
}
export interface ScmRequestOutput {
    data: unknown;
    next: string | null;
}
export interface ScmRequestCapability {
    request(input: ScmRequestInput): Promise<ScmRequestOutput>;
}
export type ScmCheckConclusion = "success" | "failure" | "neutral";
export interface ScmCheckPublishInput {
    repository: string;
    name: string;
    headSha: string;
    conclusion: ScmCheckConclusion;
    title: string;
    summary: string;
    detailsUrl?: string;
}
export interface ScmCheckPublishCapability {
    publish(input: ScmCheckPublishInput): Promise<{
        id: number;
    }>;
}
export interface ScmReviewRejectInput {
    repository: string;
    pullNumber: number;
    body: string;
    commitId?: string;
}
export interface ScmReviewRejectCapability {
    reject(input: ScmReviewRejectInput): Promise<{
        id: number;
    }>;
}
export interface PluginCapabilityImplementations {
    "source.pull": SourcePullCapability;
    "event.receive": EventReceiveCapability;
    "email.send": EmailSendCapability;
    "team_chat.connect": TeamChatConnectCapability;
    "team_chat.send": TeamChatSendCapability;
    "embedding.embed": EmbeddingCapability;
    "chat.complete": ChatCompleteCapability;
    "scm.request": ScmRequestCapability;
    "scm.check.publish": ScmCheckPublishCapability;
    "scm.review.reject": ScmReviewRejectCapability;
}
export type PluginImplementations = Partial<PluginCapabilityImplementations>;
export interface PluginManifest {
    protocolVersion: typeof PLUGIN_PROTOCOL_VERSION;
    id: string;
    name: string;
    version: string;
    capabilities: PluginCapabilityContracts;
    permissions: {
        network: readonly string[];
        /** Send mail over SMTP to the server the installation's owner chooses. */
        smtp?: true;
    };
    configurationSchema?: Readonly<Record<string, unknown>>;
    secretSchema?: Readonly<Record<string, unknown>>;
}
export interface BrainoPlugin {
    readonly manifest: Readonly<PluginManifest>;
    readonly capabilities: Readonly<PluginImplementations>;
}
/**
 * What a manifest offers for one configuration key: the JSON Schema `default`
 * of that property, and its `examples` as suggested values, default first.
 */
export declare function pluginConfigurationChoices(manifest: Readonly<PluginManifest>, key: string): {
    default: string | null;
    suggested: readonly string[];
};
export declare function parsePluginManifest(value: unknown): Readonly<PluginManifest>;
export declare function definePlugin(input: {
    manifest: PluginManifest;
    capabilities: PluginImplementations;
}): BrainoPlugin;
export declare function pluginCapability<K extends PluginCapabilityName>(plugin: BrainoPlugin, capability: K): PluginCapabilityImplementations[K];
export declare function pluginProvidesCapability(manifest: Readonly<PluginManifest>, capability: PluginCapabilityName): boolean;
