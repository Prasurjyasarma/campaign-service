import type {
  BrandProfile,
  CampaignType,
  CreatorType,
  GoalContribution,
} from '../models/campaign.types.js';

export interface GoalInput {
  campaignType: CampaignType;
  creatorType: CreatorType;
  spots: number;
  videosPerCreator: number | null;
}

export function calculateGoalContribution(
  profile: BrandProfile,
  input: GoalInput,
): GoalContribution {
  const expectedCompletions = input.spots * profile.completionRate;

  // adVideos counts videos delivered by UGC creators
  const adVideos =
    input.creatorType === 'ugc' && input.videosPerCreator !== null
      ? expectedCompletions * input.videosPerCreator
      : 0;

  // storeVisits counts completed store visits, regardless of creator type; shipped campaigns never count
  const storeVisits = input.campaignType === 'in_store' ? expectedCompletions : 0;

  return {
    adVideos: roundGoal(adVideos),
    storeVisits: roundGoal(storeVisits),
    monthlyTargets: {
      adVideos: profile.monthlyGoals.adVideos,
      storeVisits: profile.monthlyGoals.storeVisits,
    },
  };
}

function roundGoal(value: number): number {
  return Math.round(value * 100) / 100;
}
