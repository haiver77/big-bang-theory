const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const {
  applyLearningContent,
  createCompletenessReport,
  episodeFromTranscript,
  getEpisodeCoverage,
  validateEpisodes,
  validateLearningContentCoverage
} = require('../scripts/content');

const root = path.resolve(__dirname, '..');
const transcriptDirectory = path.join(root, 'transcript_original');
const sidecarDirectory = path.join(root, 'content');
const packageDirectory = path.join(root, 'public', 'content');

function readEpisodes() {
  return fs.readdirSync(transcriptDirectory)
    .filter((filename) => filename.toLowerCase().endsWith('.md'))
    .map((filename) => episodeFromTranscript(
      filename,
      fs.readFileSync(path.join(transcriptDirectory, filename), 'utf8')
    ))
    .sort((left, right) => left.season - right.season ||
      left.episodeNumber - right.episodeNumber);
}

test('season sidecars cover every source episode with reviewed, source-linked vocabulary', () => {
  const episodes = readEpisodes();
  const seasons = [...new Set(episodes.map((episode) => episode.season))];

  for (const season of seasons) {
    const filename = `season-${String(season).padStart(2, '0')}-learning.json`;
    const sidecar = JSON.parse(fs.readFileSync(path.join(sidecarDirectory, filename), 'utf8'));
    assert.equal(sidecar.season, season);
    validateLearningContentCoverage(episodes, sidecar, season);
    applyLearningContent(episodes, sidecar);
  }

  assert.deepEqual(validateEpisodes(episodes), []);
  for (const episode of episodes) {
    const coverage = getEpisodeCoverage(episode);
    assert.ok(coverage.vocabularyComplete, `${episode.id} is below vocabulary coverage`);
    assert.ok(coverage.vocabularyCategoryCoverage.phrasalVerbs.reviewComplete);
    assert.ok(coverage.vocabularyCategoryCoverage.idioms.reviewComplete);
    for (const entry of episode.vocabulary) {
      const block = episode.blocks.find((candidate) => candidate.id === entry.sourceBlockId);
      assert.ok(block, `${entry.id} has no source block`);
      assert.ok(
        block.text.toLocaleLowerCase().includes(entry.expression.toLocaleLowerCase()),
        `${entry.id} expression is absent from its cited source block`
      );
      assert.equal(entry.reviewStatus, 'reviewed');
      assert.ok(entry.equivalentEs || entry.explanationEs, `${entry.id} needs reviewed Spanish`);
    }
  }
  const report = createCompletenessReport(episodes);
  assert.equal(report.gates.vocabulary.passed, true);
  assert.equal(report.gates.seasonOne.passed, true);
  assert.equal(report.gates.dialogue.passed, false);
  assert.equal(report.gates.contextCoverage.passed, false);
  assert.equal(report.incompleteEpisodeCount, 0);
});

test('sidecar coverage validation rejects missing, duplicate, and unexpected episode IDs', () => {
  const episode = readEpisodes()[0];
  const complete = {
    schemaVersion: 1,
    season: episode.season,
    episodes: [{
      episodeId: episode.id,
      translations: [],
      vocabulary: [],
      vocabularyCoverageReview: {
        phrasalVerbs: { reviewStatus: 'reviewed', exhaustive: true },
        idioms: { reviewStatus: 'reviewed', exhaustive: true }
      },
      notApplicableBlockIds: []
    }]
  };
  validateLearningContentCoverage([episode], complete, episode.season);
  assert.throws(
    () => validateLearningContentCoverage([episode], {
      ...complete,
      episodes: [{ ...complete.episodes[0], vocabularyCoverageReview: undefined }]
    }, episode.season),
    /missing exhaustive.*review records/
  );

  assert.throws(
    () => validateLearningContentCoverage([episode], { ...complete, episodes: [] }, episode.season),
    /missing/
  );
  assert.throws(
    () => validateLearningContentCoverage([episode], {
      ...complete,
      episodes: [complete.episodes[0], complete.episodes[0]]
    }, episode.season),
    /duplicate/
  );
  assert.throws(
    () => validateLearningContentCoverage([episode], {
      ...complete,
      episodes: [{ ...complete.episodes[0], episodeId: 's99e99' }]
    }, episode.season),
    /unexpected/
  );
  assert.throws(
    () => validateLearningContentCoverage([episode], {
      ...complete,
      schemaVersion: 2
    }, episode.season),
    /schemaVersion 1/
  );
  assert.throws(
    () => validateLearningContentCoverage([episode], complete, episode.season + 1),
    /declare season/
  );
});

test('vocabulary accepts only the three reviewed categories and requires Spanish support', () => {
  const episode = readEpisodes()[0];
  const block = episode.blocks.find((candidate) => candidate.type === 'dialogue');
  const entry = {
    id: `${episode.id}-v01`,
    sourceBlockId: block.id,
    expression: 'So',
    categories: ['idiom'],
    definitionEn: 'A test term.',
    equivalentEs: 'así que',
    reviewStatus: 'reviewed'
  };
  const applyEntry = (vocabularyEntry) => applyLearningContent([episode], {
    schemaVersion: 1,
    season: episode.season,
    episodes: [{
      episodeId: episode.id,
      translations: [],
      vocabularyCoverageReview: {
        phrasalVerbs: { reviewStatus: 'reviewed', exhaustive: true },
        idioms: { reviewStatus: 'reviewed', exhaustive: true }
      },
      notApplicableBlockIds: [],
      vocabulary: [vocabularyEntry]
    }]
  });

  applyEntry({ ...entry, categories: ['collocation'] });
  assert.ok(validateEpisodes([episode]).some((error) =>
    error.includes('Incomplete vocabulary record')
  ));

  applyEntry({ ...entry, equivalentEs: undefined });
  assert.ok(validateEpisodes([episode]).some((error) =>
    error.includes('Incomplete vocabulary record')
  ));
});

test('episode completeness needs exhaustive reviews, not dialogue/context translations or advanced terms', () => {
  const episode = episodeFromTranscript(
    's01e01-example.md',
    '# Season 01 Episode 01: Example\n\n**Sheldon:** The result is remarkable.\n'
  );
  const sidecar = {
    schemaVersion: 1,
    season: episode.season,
    episodes: [{
      episodeId: episode.id,
      translations: [],
      notApplicableBlockIds: [],
      vocabulary: [{
        id: `${episode.id}-v01`,
        sourceBlockId: episode.blocks[0].id,
        expression: 'remarkable',
        categories: ['advanced vocabulary'],
        definitionEn: 'Worth noting.',
        equivalentEs: 'notable',
        reviewStatus: 'reviewed'
      }],
      vocabularyCoverageReview: {
        phrasalVerbs: { reviewStatus: 'reviewed', exhaustive: true },
        idioms: { reviewStatus: 'reviewed', exhaustive: true }
      }
    }]
  };

  applyLearningContent([episode], sidecar);
  assert.equal(getEpisodeCoverage(episode).vocabularyComplete, true);
  assert.equal(episode.completeness.status, 'complete');
  assert.equal(episode.completeness.translationStatus, 'not_provided');
  assert.equal(getEpisodeCoverage(episode).reviewedVocabularyCount, 1);

  sidecar.episodes[0].vocabularyCoverageReview.idioms.exhaustive = false;
  applyLearningContent([episode], sidecar);
  assert.equal(getEpisodeCoverage(episode).vocabularyComplete, false);
  assert.equal(episode.completeness.status, 'incomplete');
});

test('duplicate phrasal-verb or idiom expression-and-sense entries are rejected', () => {
  const episode = episodeFromTranscript(
    's01e01-example.md',
    '# Season 01 Episode 01: Example\n\n**Sheldon:** He will figure it out.\n'
  );
  const entry = {
    id: `${episode.id}-v01`,
    sourceBlockId: episode.blocks[0].id,
    expression: 'figure it out',
    categories: ['phrasal verb'],
    definitionEn: 'Understand or solve something.',
    equivalentEs: 'resolverlo',
    reviewStatus: 'reviewed'
  };
  applyLearningContent([episode], {
    schemaVersion: 1,
    season: episode.season,
    episodes: [{
      episodeId: episode.id,
      translations: [],
      notApplicableBlockIds: [],
      vocabularyCoverageReview: {
        phrasalVerbs: { reviewStatus: 'reviewed', exhaustive: true },
        idioms: { reviewStatus: 'reviewed', exhaustive: true }
      },
      vocabulary: [entry, { ...entry, id: `${episode.id}-v02` }]
    }]
  });
  assert.ok(validateEpisodes([episode]).some((error) =>
    error.includes('Duplicate vocabulary expression and sense')
  ));
});

test('vocabulary expressions must occur as exact terms in their cited transcript block', () => {
  const episode = episodeFromTranscript(
    's01e01-example.md',
    '# Season 01 Episode 01: Example\n\n**Sheldon:** He knowingly left.\n'
  );
  const block = episode.blocks[0];
  const sidecar = {
    schemaVersion: 1,
    season: episode.season,
    episodes: [{
      episodeId: episode.id,
      translations: [],
      notApplicableBlockIds: [],
      vocabularyCoverageReview: {
        phrasalVerbs: { reviewStatus: 'reviewed', exhaustive: true },
        idioms: { reviewStatus: 'reviewed', exhaustive: true }
      },
      vocabulary: [{
        id: `${episode.id}-v01`,
        sourceBlockId: block.id,
        expression: 'know',
        categories: ['advanced vocabulary'],
        definitionEn: 'A test term.',
        equivalentEs: 'saber',
        reviewStatus: 'reviewed'
      }]
    }]
  };
  applyLearningContent([episode], sidecar);
  assert.ok(validateEpisodes([episode]).some((error) =>
    error.includes('Vocabulary expression does not occur')
  ));
});

test('generated packages include vocabulary and matching SHA-256 integrity data', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(packageDirectory, 'manifest.json'), 'utf8'));
  assert.equal(manifest.schemaVersion, 3);
  assert.equal(manifest.contentVersion, 3);

  for (const season of manifest.seasons) {
    const packageData = JSON.parse(fs.readFileSync(
      path.join(packageDirectory, path.basename(season.packageUrl)),
      'utf8'
    ));
    assert.equal(packageData.schemaVersion, 3);
    assert.equal(packageData.contentVersion, 3);
    const digest = crypto.createHash('sha256')
      .update(JSON.stringify(packageData), 'utf8').digest('hex');
    assert.equal(digest, season.integritySha256);
    for (const episode of packageData.episodes) {
      assert.ok(Array.isArray(episode.vocabulary));
      for (const entry of episode.vocabulary) {
        assert.ok(episode.blocks.some((block) =>
          block.id === entry.sourceBlockId &&
          block.text.toLocaleLowerCase().includes(entry.expression.toLocaleLowerCase())
        ), `${entry.id} does not link to the package transcript block`);
        if (entry.categories.includes('phrasal verb') || entry.categories.includes('idiom')) {
          assert.equal(entry.reviewStatus, 'reviewed');
          assert.ok(entry.equivalentEs || entry.explanationEs);
        }
      }
    }
  }
});

