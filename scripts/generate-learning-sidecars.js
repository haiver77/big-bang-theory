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
    const missingCategories = Object.entries(coverage.vocabularyCategoryCoverage)
      .filter(([, category]) => !category.reviewComplete || category.unresolvedEntryIds.length)
      .map(([name, category]) =>
        `${name}${category.unresolvedEntryIds.length
          ? ` has entries without Spanish support: ${category.unresolvedEntryIds.join(', ')}` : ''}`
      );
    errors.push(`${episode.id}: missing exhaustive vocabulary review coverage for ${missingCategories.join('; ')}`);
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  for (const episode of episodes) {
    const counts = Object.fromEntries([
      ['advanced vocabulary', 'advanced'],
      ['phrasal verb', 'phrasal verbs'],
      ['idiom', 'idioms']
    ].map(([category, label]) => [
      label,
      episode.vocabulary.filter((entry) => entry.categories.includes(category)).length
    ]));
    console.log(
      `${episode.id}: total=${episode.vocabulary.length}, advanced=${counts.advanced}, ` +
      `phrasalVerbs=${counts['phrasal verbs']}, idioms=${counts.idioms}`
    );
  }
  console.log(`Validated source-linked phrasal-verb and idiom reviews for ${episodes.length} episodes.`);
}
