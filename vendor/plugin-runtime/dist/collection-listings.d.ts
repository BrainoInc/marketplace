/**
 * A collection listing is what the marketplace offers a workspace to add: the
 * kinds of record a collection keeps, the policies its agents follow, and,
 * when an app fills it, the source plugin and how the plugin's record types
 * become the collection's records. A record is a Braino node type with a
 * `kind` that tells records of one node type apart (a Meeting and a File are
 * both `reference`s). The core checks node types against its catalog; this
 * parser only checks shape, so the marketplace can validate listings with
 * nothing but this package.
 */
export interface CollectionRecordType {
    /** What people call one record, e.g. "Action item". Unique in a listing. */
    readonly name: string;
    /** The Braino node type it is stored as, e.g. "action". */
    readonly nodeType: string;
    /** Tells records of one node type apart, e.g. "action_item". */
    readonly kind?: string;
    readonly description: string;
    /** The fields a record carries beyond its text, e.g. ["assignee", "due"]. */
    readonly fields: readonly string[];
}
export interface CollectionListing {
    /** Publisher-scoped, e.g. "braino.meetings" or "kestrel.linear-roadmap". */
    readonly id: string;
    readonly name: string;
    readonly description: string;
    readonly publisher: string;
    /** Words people search for it by, beyond its name and description. */
    readonly keywords: readonly string[];
    /** A Braino code template the collection is made from; first-party listings only. */
    readonly template?: string;
    readonly records: readonly CollectionRecordType[];
    /** Plain rules every agent in a workspace that adds it follows. */
    readonly policies: readonly string[];
    /** The app that fills it, the source plugin that reads it, and which of its record types becomes which record. */
    readonly fillsFrom?: {
        /** The app's name as people know it, e.g. "Fireflies". */
        readonly app: string;
        readonly pluginId: string;
        readonly map: Readonly<Record<string, string>>;
    };
}
/**
 * What a collection is for. Every collection's listing names exactly one as
 * its category, and Add a collection lists collections under them, so someone
 * picks what they need first and then the app that fills it.
 */
export declare const COLLECTION_USE_CASES: readonly ["Team communication and meetings", "Version control", "Issue tracking", "Docs and notes", "Decisions", "Product ideas", "Testing", "How your team works", "Agents"];
export type CollectionUseCase = (typeof COLLECTION_USE_CASES)[number];
/** The use case a collection listing's categories name, if they name exactly one. */
export declare function collectionUseCase(categories: readonly string[]): CollectionUseCase | undefined;
/** What a source plugin says one document is, so the core can store it as a typed record. */
export interface ConnectorRecord {
    /** The plugin's name for this kind of item, e.g. "meeting" or "action_item". */
    type: string;
    /** Structured values the record keeps beyond its text. */
    fields?: Record<string, unknown>;
    /** Relations to other documents of the same source, by their external IDs. */
    links?: {
        relation: string;
        to: string;
    }[];
}
export declare function parseCollectionListing(value: unknown): Readonly<CollectionListing>;
export declare function parseConnectorRecord(value: unknown): ConnectorRecord;
