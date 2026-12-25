const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  episodeFromTranscript, validateEpisodes, applyLearningContent,
  createCompletenessReport
} = require('./content');

const root = path.resolve(__dirname, '..');
const sourceDirectory = path.join(root, 'transcript_original');
const publicDirectory = path.join(root, 'public');
const outputDirectory = path.join(root, 'dist');
const contentDirectory = path.join(publicDirectory, 'content');
const learningContentFile = path.join(root, 'content', 'season-01-learning.json');

function build() {
  if (!fs.existsSync(sourceDirectory)) throw new Error('transcript_original/ is required');

  function writeLocalPackage(filename, data) {
    fs.writeFileSync(
      path.join(contentDirectory, filename),
      `window.__SCENE_READER_LOCAL_PACKAGE__ = ${JSON.stringify(data)};\n`
    );
  }

  const sourceFiles = fs.readdirSync(sourceDirectory)
    .filter((filename) => filename.toLowerCase().endsWith('.md'))
    .sort((left, right) => {
      const a = /^s(\d+)e(\d+)/i.exec(left);
      const b = /^s(\d+)e(\d+)/i.exec(right);
      return Number(a?.[1] || 0) - Number(b?.[1] || 0) ||
        Number(a?.[2] || 0) - Number(b?.[2] || 0) ||
        left.localeCompare(right);
    });

  let episodes = sourceFiles.map((filename) =>
    episodeFromTranscript(filename, fs.readFileSync(path.join(sourceDirectory, filename), 'utf8')));
  if (fs.existsSync(learningContentFile)) {
    const learningContent = JSON.parse(fs.readFileSync(learningContentFile, 'utf8'));
    if (learningContent.season !== 1) throw new Error('Season 1 learning sidecar must declare season 1');
    episodes = applyLearningContent(episodes, learningContent);
  } else {
    episodes = applyLearningContent(episodes, { schemaVersion: 1, episodes: [] });
  }
  const errors = validateEpisodes(episodes);
  if (errors.length) throw new Error(`Content validation failed:\n${errors.join('\n')}`);

  fs.rmSync(contentDirectory, { recursive: true, force: true });
  fs.mkdirSync(contentDirectory, { recursive: true });

  const seasons = [...new Set(episodes.map((episode) => episode.season))];
  const packageDataBySeason = new Map(seasons.map((season) => [season, {
    schemaVersion: 2,
    contentVersion: 2,
    season,
    episodes: episodes.filter((episode) => episode.season === season).map((episode) => ({
      id: episode.id,
      season: episode.season,
      episodeNumber: episode.episodeNumber,
      title: episode.title,
      blocks: episode.blocks.map(({ id, sequence, type, text, speaker }) => ({
        id, sequence, type, text, ...(speaker ? { speaker } : {})
      }))
    }))
  }]));
  const manifest = {
    schemaVersion: 2,
    contentVersion: 2,
    episodeCount: episodes.length,
    seasons: seasons.map((season) => {
      const seasonEpisodes = episodes.filter((episode) => episode.season === season);
      return {
        season,
        episodeCount: seasonEpisodes.length,
        packageUrl: `content/season-${String(season).padStart(2, '0')}.json`,
        integritySha256: crypto.createHash('sha256')
          .update(JSON.stringify(packageDataBySeason.get(season)), 'utf8').digest('hex'),
        episodes: seasonEpisodes.map((episode) => ({
          id: episode.id,
          season: episode.season,
          episodeNumber: episode.episodeNumber,
          title: episode.title,
          blockCount: episode.blocks.length,
          dialogueBlockCount: episode.blocks.filter((block) => block.type === 'dialogue').length
        }))
      };
    })
  };
  fs.writeFileSync(path.join(contentDirectory, 'manifest.json'), `${JSON.stringify(manifest)}\n`);
  writeLocalPackage('manifest.js', manifest);
  for (const season of seasons) {
    const packageData = packageDataBySeason.get(season);
    const filename = `season-${String(season).padStart(2, '0')}`;
    fs.writeFileSync(path.join(contentDirectory, `${filename}.json`), `${JSON.stringify(packageData)}\n`);
    writeLocalPackage(`${filename}.js`, packageData);
  }

  const report = createCompletenessReport(episodes);
  fs.rmSync(outputDirectory, { recursive: true, force: true });
  fs.cpSync(publicDirectory, outputDirectory, { recursive: true });
  fs.copyFileSync(path.join(root, 'index.html'), path.join(outputDirectory, 'index.html'));
  fs.writeFileSync(
    path.join(outputDirectory, 'content', 'content-report.json'),
    `${JSON.stringify(report, null, 2)}\n`
  );
  console.log(`Built ${episodes.length} episodes across ${seasons.length} seasons; ${report.totals.sourceBlocks} source blocks.`);
  console.log(`${report.incompleteEpisodeCount} episodes remain visibly incomplete; Season 1 learning content is ${report.seasonOneStatus}.`);
}

if (require.main === module) {
  try {
    build();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { build };
