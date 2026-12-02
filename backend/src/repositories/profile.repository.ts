import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BrandProfile } from '../models/campaign.types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export class ProfileRepository {
  private readonly profiles = new Map<string, BrandProfile>();

  constructor(initialProfiles?: BrandProfile[]) {
    if (initialProfiles) {
      for (const p of initialProfiles) {
        this.profiles.set(p.brandId, p);
      }
    } else {
      const defaultPath = path.resolve(__dirname, '../../fixtures/profile.json');
      if (fs.existsSync(defaultPath)) {
        const raw = fs.readFileSync(defaultPath, 'utf-8');
        const profile = JSON.parse(raw) as BrandProfile;
        this.profiles.set(profile.brandId, profile);
      }
    }
  }

  findById(brandId: string): BrandProfile | null {
    return this.profiles.get(brandId) ?? null;
  }
}
