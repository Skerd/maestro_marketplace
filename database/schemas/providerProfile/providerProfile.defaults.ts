import type {HydratedDocument} from "mongoose";
import type {ObjectId} from "mongodb";
import ProviderProfile, {type IProviderProfile} from "./providerProfile";
import {getLogger, serverLogger} from "@coreModule/loggers/serverLog";
import {ICompany} from "@coreModule/database/schemas/company/company";
import {IUser} from "@coreModule/database/schemas/user/user";
import {demoSeedTag} from "@coreModule/database/demo/demoSeed";
import {resolveDemoVideosFromUrls} from "@coreModule/database/demo/demoMedia";
import {PROVIDER_PORTFOLIO_CLIPS} from "@marketplaceModule/database/demo/marketplace.demo.media";

export type ProviderProfileSeed = {
    seedKey: string;
    bio: string;
    skills: string[];
    availability?: {dayOfWeek: number; startTime: string; endTime: string}[];
    /** IANA zone of `availability`; omitted uses the company's zone (D105). */
    timezone?: string;
    /** Pexels clip URLs for the portfolio's videos. */
    portfolioClipUrls?: readonly string[];
};

const weekdayBusinessHours = [
    {dayOfWeek: 1, startTime: "09:00", endTime: "17:00"},
    {dayOfWeek: 2, startTime: "09:00", endTime: "17:00"},
    {dayOfWeek: 3, startTime: "09:00", endTime: "17:00"},
    {dayOfWeek: 4, startTime: "09:00", endTime: "17:00"},
    {dayOfWeek: 5, startTime: "09:00", endTime: "17:00"},
];

export const defaultProviderProfileSeeds: readonly ProviderProfileSeed[] = [
    {
        seedKey: "profile-provider",
        bio: "DEMO construction brigade — a site engineer and a crew of builders, tilers and plasterers with 15 years of renovations, new houses and facades around Tirana and Durrës. Site visits Monday to Saturday.",
        skills: [
            "Apartment Renovation",
            "Bathroom Renovation",
            "Shell Construction",
            "Masonry",
            "Tiling",
            "Plastering",
            "Waterproofing",
            "Facade Insulation",
        ],
        availability: weekdayBusinessHours,
        timezone: "Europe/Tirane",
        portfolioClipUrls: PROVIDER_PORTFOLIO_CLIPS,
    },
];

export type CreateProviderProfilesResult = {
    providerProfiles: HydratedDocument<IProviderProfile>[];
    bySeedKey: Record<string, HydratedDocument<IProviderProfile>>;
};

export async function createProviderProfiles(
    parentLogger: serverLogger,
    company: ICompany,
    providerUser: IUser,
): Promise<CreateProviderProfilesResult> {
    const logger = getLogger("mongoDbInitialization-createProviderProfiles", parentLogger);
    logger.start("Creating provider profiles...");

    const usersBySeedKey: Record<string, IUser> = {
        "profile-provider": providerUser,
    };

    const providerProfiles: HydratedDocument<IProviderProfile>[] = [];
    const bySeedKey: Record<string, HydratedDocument<IProviderProfile>> = {};

    for (const seed of defaultProviderProfileSeeds) {
        try {
            const user = usersBySeedKey[seed.seedKey];
            if (!user) {
                logger.warn(`Skipping profile "${seed.seedKey}": user mapping not found`);
                continue;
            }

            const seedTag = demoSeedTag(seed.seedKey);
            let existing = await ProviderProfile.findOne({
                company: company._id,
                user: user._id,
            });

            const clipUrls = seed.portfolioClipUrls ?? [];
            const clipIds = clipUrls.length ? await resolveDemoVideosFromUrls(clipUrls, company, user._id, logger) : new Map<string, ObjectId>();
            const payload = {
                user: user._id,
                company: company._id,
                bio: seed.bio,
                skills: seed.skills,
                availability: seed.availability ?? [],
                ...(seed.timezone && {timezone: seed.timezone}),
                portfolioVideos: clipUrls.flatMap((url) => clipIds.get(url) ?? []),
                createdBy: user._id,
            };

            if (!existing) {
                existing = await ProviderProfile.create(payload);
                logger.debug(`Successfully created provider profile (${seedTag})`);
            } else {
                existing.set(payload);
                await existing.save();
                logger.debug(`Provider profile (${seedTag}) already exists; updated fields`);
            }

            providerProfiles.push(existing);
            bySeedKey[seed.seedKey] = existing;
        } catch (e: unknown) {
            const message = e instanceof Error ? e.message : String(e);
            logger.err(`Error creating provider profile '${seed.seedKey}': ${message}`);
        }
    }

    if (providerProfiles.length === 0) {
        logger.fail("Failed to create provider profiles!");
    } else {
        logger.finish("Finished creating provider profiles!", providerProfiles.length);
    }

    return {providerProfiles, bySeedKey};
}
