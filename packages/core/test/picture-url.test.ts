/**
 * Which addresses of the osu! website the application downloads pictures from: the profile
 * pictures' host, and four folders of the assets host. Anything that could make an address read
 * as another one (a user name, a port, white space, a way out of a folder) is refused.
 */
import { describe, expect, it } from 'vitest';
import {
  isWebsitePictureUrl,
  websitePictureKind,
  websitePictureMaxBytes,
} from '../src/osu-api/picture-url.ts';
import { checkExportOnline } from '../src/export/online.ts';
import { sampleOnline } from '../../../test-support/scene-data.ts';

const ACCEPTED: readonly [string, ReturnType<typeof websitePictureKind>][] = [
  ['https://a.ppy.sh/6000001?1700000000.png', 'avatar'],
  ['https://a.ppy.sh/6000001', 'avatar'],
  ['https://a.ppy.sh/', 'avatar'],
  ['https://assets.ppy.sh/user-cover-presets/4/example.jpeg', 'cover'],
  ['https://assets.ppy.sh/user-profile-covers/6000001/example.png', 'cover'],
  ['https://assets.ppy.sh/profile-badges/example@2x.png', 'badge'],
  ['https://assets.ppy.sh/beatmaps/3001/covers/card.jpg?1700000000', 'beatmapCover'],
  ['https://assets.ppy.sh/beatmaps/123456789012/covers/card@2x.jpg', 'beatmapCover'],
];

const REFUSED = [
  '',
  'a.ppy.sh/1.png',
  'http://a.ppy.sh/1.png',
  'https://a.ppy.sh.example/1.png',
  'https://user@a.ppy.sh/1.png',
  'https://user:secret@assets.ppy.sh/profile-badges/1.png',
  'https://a.ppy.sh:8443/1.png',
  'https://assets.ppy.sh:8443/profile-badges/1.png',
  'https://assets.ppy.sh@elsewhere.example/profile-badges/1.png',
  'https://elsewhere.example/profile-badges/1.png',
  'https://www.ppy.sh/profile-badges/1.png',
  'ord://picture/1',
  'data:image/png;base64,AAAA',
  'https://a.ppy.sh/1\u007f.png',
  'https://a.ppy.sh/1\t.png',
  // The dots of the hosts are dots.
  'https://axppy.sh/1.png',
  'https://a-ppy.sh/1.png',
  'https://assetsxppy.sh/profile-badges/1.png',
  'https://assets-ppy.sh/profile-badges/1.png',
  'https://a.ppy.sh/ 1.png',
  'https://a.ppy.sh/1.png\n',
  'https://a.ppy.sh/1é.png',
  // The assets host's other folders, and the folders' names without their slash.
  'https://assets.ppy.sh/',
  'https://assets.ppy.sh/other/1.png',
  'https://assets.ppy.sh/profile-badges',
  'https://assets.ppy.sh/profile-badgesx/1.png',
  'https://assets.ppy.sh/user-profile-cover/1.png',
  'https://assets.ppy.sh/beatmaps/covers/card.jpg',
  'https://assets.ppy.sh/beatmaps/abc/covers/card.jpg',
  'https://assets.ppy.sh/beatmaps//covers/card.jpg',
  'https://assets.ppy.sh/beatmaps/12/covers',
  'https://assets.ppy.sh/beatmaps/1234567890123/covers/card.jpg',
  'https://assets.ppy.sh/beatmaps/3001/audio/preview.mp3',
  'https://assets.ppy.sh/Profile-Badges/1.png',
  // Ways out of a folder.
  'https://assets.ppy.sh/profile-badges/%252e%252e/other/1.png',
  'https://assets.ppy.sh/profile-badges/a%00.png',
  'https://assets.ppy.sh/profile-badges/a%25.png',
  'https://assets.ppy.sh/profile-badges/../other/1.png',
  'https://assets.ppy.sh/profile-badges/%2e%2e/other/1.png',
  'https://assets.ppy.sh/profile-badges/%2E%2E/other/1.png',
  'https://assets.ppy.sh/profile-badges/a%2fb.png',
  'https://assets.ppy.sh/profile-badges/a%5Cb.png',
  'https://assets.ppy.sh/profile-badges/a\\b.png',
  `https://a.ppy.sh/${'x'.repeat(2001)}`,
];

describe('the website pictures that are downloaded', () => {
  it.each(ACCEPTED)('accepts %s as a %s', (url, kind) => {
    expect(websitePictureKind(url)).toBe(kind);
    expect(isWebsitePictureUrl(url)).toBe(true);
  });

  it.each(REFUSED)('refuses %j', (url) => {
    expect(websitePictureKind(url)).toBeNull();
    expect(isWebsitePictureUrl(url)).toBe(false);
  });

  it('takes as much address as a long picture name needs, and no more', () => {
    expect(isWebsitePictureUrl(`https://a.ppy.sh/${'x'.repeat(2000)}`)).toBe(true);
  });

  it('lets a profile cover be 4 MB and everything else 2 MB', () => {
    expect(websitePictureMaxBytes('cover')).toBe(4 * 1024 * 1024);
    for (const kind of ['avatar', 'badge', 'beatmapCover'] as const) {
      expect(websitePictureMaxBytes(kind)).toBe(2 * 1024 * 1024);
    }
  });
});

describe('the pictures a job lists', () => {
  const picture = (url: string) => ({ url, sha256: 'a'.repeat(64) });
  const BADGE = 'https://assets.ppy.sh/profile-badges/a.png';
  /** The sample job's online data, whose player has the badge `BADGE`, listing `pictures`. */
  const listing = (pictures: unknown[]) => {
    const online = sampleOnline();
    online.player!.badgeList = [{ imageUrl: BADGE, description: 'made up' }];
    (online as { pictures: unknown[] }).pictures = pictures;
    return online;
  };

  it('are addresses of the website, each once, with a hash', () => {
    expect(() => checkExportOnline(listing([picture(BADGE)]), 'o')).not.toThrow();
    expect(() => checkExportOnline(listing([]), 'o')).not.toThrow();
    expect(() =>
      checkExportOnline(listing([picture('https://elsewhere.example/a.png')]), 'o'),
    ).toThrow(/o\.pictures\[0\]\.url must be a picture of the website’s image hosts/);
    expect(() => checkExportOnline(listing([picture(BADGE), picture(BADGE)]), 'o')).toThrow(
      /o\.pictures\[1\]\.url/,
    );
    expect(() => checkExportOnline(listing([{ url: BADGE, sha256: 'A'.repeat(64) }]), 'o')).toThrow(
      /o\.pictures\[0\]\.sha256/,
    );
    expect(() => checkExportOnline(listing([{ url: BADGE }]), 'o')).toThrow(/sha256/);
    expect(() => checkExportOnline(listing(['x']), 'o')).toThrow();
  });

  it('are at most 120', () => {
    const many = Array.from({ length: 121 }, (_, n) =>
      picture(`https://assets.ppy.sh/profile-badges/${n}.png`),
    );
    expect(() => checkExportOnline(listing(many), 'o')).toThrow(/o\.pictures/);
  });

  it('are the ones the job’s player and best scores name, in a job’s online data', () => {
    const online = sampleOnline();
    online.player!.coverUrl = 'https://assets.ppy.sh/user-profile-covers/7/c.png';
    online.player!.badgeList = [{ imageUrl: BADGE, description: 'made up' }];
    online.topPlays![0]!.beatmap = {
      title: 't',
      version: 'v',
      coverUrl: 'https://assets.ppy.sh/beatmaps/1/covers/card.jpg',
    };
    online.pictures = [
      picture(online.player!.coverUrl),
      picture(BADGE),
      picture('https://assets.ppy.sh/beatmaps/1/covers/card.jpg'),
    ];
    expect(() => checkExportOnline(online, 'online')).not.toThrow();
    online.pictures.push(picture('https://assets.ppy.sh/profile-badges/other.png'));
    expect(() => checkExportOnline(online, 'online')).toThrow(/online\.pictures\[3\]\.url/);
  });

  it('refuse a cover, badge or beatmap cover of the wrong kind in the data they come with', () => {
    const wrongCover = sampleOnline();
    wrongCover.player!.coverUrl = BADGE;
    expect(() => checkExportOnline(wrongCover, 'online')).toThrow(/coverUrl/);
    const wrongBadge = sampleOnline();
    wrongBadge.player!.badgeList = [
      { imageUrl: 'https://assets.ppy.sh/user-profile-covers/1/c.png', description: '' },
    ];
    expect(() => checkExportOnline(wrongBadge, 'online')).toThrow(/badgeList\[0\]\.imageUrl/);
    const tooMany = sampleOnline();
    tooMany.player!.badgeList = Array.from({ length: 9 }, (_, n) => ({
      imageUrl: `https://assets.ppy.sh/profile-badges/${n}.png`,
      description: '',
    }));
    expect(() => checkExportOnline(tooMany, 'online')).toThrow(/badgeList/);
    const wrongMap = sampleOnline();
    wrongMap.topPlays![0]!.beatmap = { title: 't', version: 'v', coverUrl: BADGE };
    expect(() => checkExportOnline(wrongMap, 'online')).toThrow(/beatmap\.coverUrl/);
    const avatarAsCover = sampleOnline();
    avatarAsCover.player!.avatarUrl = BADGE;
    expect(() => checkExportOnline(avatarAsCover, 'online')).toThrow(/avatarUrl/);
  });
});
