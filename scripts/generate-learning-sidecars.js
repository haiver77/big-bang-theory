const fs = require('node:fs');
const path = require('node:path');
const {
  episodeFromTranscript,
  validateEpisodes,
  applyLearningContent,
  validateLearningContentCoverage,
  getEpisodeCoverage
} = require('./content');

const root = path.resolve(__dirname, '..');
const transcriptDirectory = path.join(root, 'transcript_original');
const contentDirectory = path.join(root, 'content');
const episodes = fs.readdirSync(transcriptDirectory)
  .filter((filename) => filename.toLowerCase().endsWith('.md'))
  .map((filename) => episodeFromTranscript(
    filename,
    fs.readFileSync(path.join(transcriptDirectory, filename), 'utf8')
  ))
  .sort((left, right) => left.season - right.season ||
    left.episodeNumber - right.episodeNumber);

const errors = [];
const seasons = [...new Set(episodes.map((episode) => episode.season))];
for (const season of seasons) {
  const filename = `season-${String(season).padStart(2, '0')}-learning.json`;
  const learningContent = JSON.parse(
    fs.readFileSync(path.join(contentDirectory, filename), 'utf8')
  );
  validateLearningContentCoverage(episodes, learningContent, season);
  applyLearningContent(episodes, learningContent);
}

errors.push(...validateEpisodes(episodes));
for (const episode of episodes) {
  const coverage = getEpisodeCoverage(episode);
  if (!coverage.vocabularyComplete) {
    errors.push(`${episode.id}: ${coverage.reviewedVocabularyCount} reviewed entries; five required`);
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Validated explicit transcript-anchored vocabulary for ${episodes.length} episodes.`);
}
