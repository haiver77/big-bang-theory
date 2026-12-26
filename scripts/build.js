const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  episodeFromTranscript, validateEpisodes, applyLearningContent,
  createCompletenessReport, getEpisodeCoverage, validateLearningContentCoverage
} = require('./content');

const root = path.resolve(__dirname, '..');
const sourceDirectory = path.join(root, 'transcript_original');
const publicDirectory = path.join(root, 'public');
const outputDirectory = path.join(root, 'dist');
const contentDirectory = path.join(publicDirectory, 'content');
const learningContentDirectory = path.join(root, 'content');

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
  const seasons = [...new Set(episodes.map((episode) => episode.season))];
  for (const season of seasons) {
    const seasonLabel = String(season).padStart(2, '0');
    const filename = `season-${seasonLabel}-learning.json`;
    const sidecarPath = path.join(learningContentDirectory, filename);
    if (!fs.existsSync(sidecarPath)) {
      throw new Error(`Required vocabulary sidecar is missing: content/${filename}`);
    }
    let learningContent;
    try {
      learningContent = JSON.parse(fs.readFileSync(sidecarPath, 'utf8'));
    } catch (error) {
      throw new Error(`Could not parse content/${filename}: ${error.message}`);
    }
    try {
      validateLearningContentCoverage(episodes, learningContent, season);
    } catch (error) {
      throw new Error(`Invalid content/${filename}: ${error.message}`);
    }
    episodes = applyLearningContent(episodes, learningContent);
  }
  const errors = validateEpisodes(episodes);
  if (errors.length) throw new Error(`Content validation failed:\n${errors.join('\n')}`);
  for (const episode of episodes) {
    const coverage = getEpisodeCoverage(episode);
    if (!coverage.vocabularyComplete) {
      const missingCategories = Object.entries(coverage.vocabularyCategoryCoverage)
        .filter(([, category]) => !category.reviewComplete || category.unresolvedEntryIds.length)
        .map(([name, category]) =>
          `${name}${category.unresolvedEntryIds.length
            ? ` (${category.unresolvedEntryIds.join(', ')} need reviewed Spanish support)` : ''}`
        );
      throw new Error(`${episode.id} is missing complete vocabulary review coverage: ${missingCategories.join('; ')}`);
    }
  }

  fs.rmSync(contentDirectory, { recursive: true, force: true });
  fs.mkdirSync(contentDirectory, { recursive: true });

  const packageDataBySeason = new Map(seasons.map((season) => [season, {
    schemaVersion: 3,
    contentVersion: 3,
    season,
    episodes: episodes.filter((episode) => episode.season === season).map((episode) => ({
      id: episode.id,
      season: episode.season,
      episodeNumber: episode.episodeNumber,
      title: episode.title,
      blocks: episode.blocks.map(({ id, sequence, type, text, speaker }) => ({
        id, sequence, type, text, ...(speaker ? { speaker } : {})
      })),
      vocabulary: episode.vocabulary
    }))
  }]));
  const manifest = {
    schemaVersion: 3,
    contentVersion: 3,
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
          dialogueBlockCount: episode.blocks.filter((block) => block.type === 'dialogue').length,
          vocabularyCount: episode.vocabulary.length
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
  console.log(`${report.incompleteEpisodeCount} episodes are missing complete phrasal-verb/idiom review coverage.`);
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
