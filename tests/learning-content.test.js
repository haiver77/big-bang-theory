const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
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

function reviewRecords(episode, vocabulary) {
  const hashIds = (ids) => crypto.createHash('sha256').update(ids.join('\n'), 'utf8').digest('hex');
  const shared = {
    reviewStatus: 'reviewed',
    exhaustive: true,
    sourceSha256: episode.sourceSha256,
    reviewedBlockCount: episode.blocks.length,
    reviewedBlockIdsSha256: hashIds(episode.blocks.map((block) => block.id))
  };
  const reviewCategory = (category) => {
    const reviewedEntryIds = vocabulary.filter((entry) =>
      entry.categories?.includes(category)).map((entry) => entry.id);
    return {
      ...shared,
      reviewedEntryCount: reviewedEntryIds.length,
      reviewedEntryIdsSha256: hashIds(reviewedEntryIds),
      ...(category === 'idiom' && reviewedEntryIds.length === 0
        ? { zeroEntryReviewNote: 'Full transcript review found no entries in this category.' }
        : {})
    };
  };
  return {
    phrasalVerbs: reviewCategory('phrasal verb'),
    idioms: reviewCategory('idiom')
  };
}

test('vocabulary sidecars have English definitions and no per-entry review status', () => {
  let vocabularyEntryCount = 0;
  for (const filename of fs.readdirSync(sidecarDirectory)
    .filter((name) => /^season-\d{2}-learning\.json$/.test(name))) {
    const sidecar = JSON.parse(fs.readFileSync(path.join(sidecarDirectory, filename), 'utf8'));
    for (const episode of sidecar.episodes) {
      for (const entry of episode.vocabulary) {
        vocabularyEntryCount += 1;
        assert.equal(Object.hasOwn(entry, 'reviewStatus'), false, `${entry.id} has reviewStatus`);
        assert.ok(
          typeof entry.definitionEn === 'string' && entry.definitionEn.trim(),
          `${entry.id} has no English definition`
        );
      }
    }
  }
  assert.ok(vocabularyEntryCount > 0);
});

test('season sidecars cover every source episode with complete, source-linked vocabulary', () => {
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
    assert.equal(
      episode.vocabularyCoverageReview.phrasalVerbs.reviewedBlockCount,
      episode.blocks.length
    );
    for (const entry of episode.vocabulary) {
      const block = episode.blocks.find((candidate) => candidate.id === entry.sourceBlockId);
      assert.ok(block, `${entry.id} has no source block`);
      assert.ok(
        block.text.toLocaleLowerCase().includes(
          (entry.sourceForm || entry.expression).toLocaleLowerCase()
        ),
        `${entry.id} expression is absent from its cited source block`
      );
      assert.equal(Object.hasOwn(entry, 'reviewStatus'), false);
      assert.ok(entry.definitionEn, `${entry.id} needs an English definition`);
      assert.ok(entry.equivalentEs || entry.explanationEs, `${entry.id} needs reviewed Spanish`);
    }
  }
  const report = createCompletenessReport(episodes);
  assert.equal(report.gates.vocabulary.passed, true);
  assert.equal(report.gates.vocabulary.reviewedEpisodeCount, episodes.length);
  assert.equal(report.gates.vocabulary.pilotEntryMinimumPassed, true);
  assert.ok(report.gates.vocabulary.pilotEntryCount > 50);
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
      vocabularyCoverageReview: reviewRecords(episode, []),
      notApplicableBlockIds: []
    }]
  };
  validateLearningContentCoverage([episode], complete, episode.season);
  const undocumentedEmptyIdioms = structuredClone(complete);
  delete undocumentedEmptyIdioms.episodes[0].vocabularyCoverageReview.idioms.zeroEntryReviewNote;
  assert.throws(
    () => validateLearningContentCoverage([episode], undocumentedEmptyIdioms, episode.season),
    /missing exhaustive.*review records/
  );
  const unchecked = structuredClone(complete);
  unchecked.episodes[0].vocabularyCoverageReview.idioms.reviewedBlockCount -= 1;
  assert.throws(
    () => validateLearningContentCoverage([episode], unchecked, episode.season),
    /missing exhaustive.*review records/
  );
  const staleSource = structuredClone(complete);
  staleSource.episodes[0].vocabularyCoverageReview.phrasalVerbs.sourceSha256 = '0'.repeat(64);
  assert.throws(
    () => validateLearningContentCoverage([episode], staleSource, episode.season),
    /missing exhaustive.*review records/
  );
  const staleEntries = structuredClone(complete);
  staleEntries.episodes[0].vocabularyCoverageReview.idioms.reviewedEntryCount = 1;
  assert.throws(
    () => validateLearningContentCoverage([episode], staleEntries, episode.season),
    /missing exhaustive.*review records/
  );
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

test('vocabulary accepts only the three categories and requires Spanish support', () => {
  const episode = readEpisodes()[0];
  const block = episode.blocks.find((candidate) => candidate.type === 'dialogue');
  const entry = {
    id: `${episode.id}-v01`,
    sourceBlockId: block.id,
    expression: 'So',
    categories: ['idiom'],
    definitionEn: 'A test term.',
    equivalentEs: 'así que'
  };
  const applyEntry = (vocabularyEntry) => applyLearningContent([episode], {
    schemaVersion: 1,
    season: episode.season,
    episodes: [{
      episodeId: episode.id,
      translations: [],
      vocabularyCoverageReview: reviewRecords(episode, [vocabularyEntry]),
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
    's01e02-example.md',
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
        equivalentEs: 'notable'
      }],
      vocabularyCoverageReview: reviewRecords(episode, [{
        id: `${episode.id}-v01`, categories: ['advanced vocabulary']
      }])
    }]
  };

  applyLearningContent([episode], sidecar);
  assert.equal(getEpisodeCoverage(episode).vocabularyComplete, true);
  assert.equal(episode.completeness.status, 'complete');
  assert.equal(episode.completeness.translationStatus, 'not_provided');
  assert.equal(getEpisodeCoverage(episode).vocabularyWithSpanishSupportCount, 1);

  sidecar.episodes[0].vocabularyCoverageReview.idioms.exhaustive = false;
  applyLearningContent([episode], sidecar);
  assert.equal(getEpisodeCoverage(episode).vocabularyComplete, false);
  assert.equal(episode.completeness.status, 'incomplete');
});

test('the pilot count gate applies only to s01e01', () => {
  const episode = episodeFromTranscript(
    's01e01-example.md',
    '# Season 01 Episode 01: Example\n\n**Sheldon:** Hello.\n'
  );
  applyLearningContent([episode], {
    schemaVersion: 1,
    season: episode.season,
    episodes: [{
      episodeId: episode.id,
      translations: [],
      notApplicableBlockIds: [],
      vocabulary: [],
      vocabularyCoverageReview: reviewRecords(episode, [])
    }]
  });
  const coverage = getEpisodeCoverage(episode);
  assert.equal(coverage.pilotVocabularyMinimumPassed, false);
  assert.equal(coverage.vocabularyComplete, false);
});

test('duplicate phrasal-verb or idiom expression-and-sense entries are rejected', () => {
  const episode = episodeFromTranscript(
    's01e01-example.md',
    '# Season 01 Episode 01: Example\n\n**Sheldon:** He figured it out and can figure it out.\n'
  );
  const entry = {
    id: `${episode.id}-v01`,
    sourceBlockId: episode.blocks[0].id,
    expression: 'figure it out',
    sourceForm: 'figured it out',
    categories: ['phrasal verb'],
    definitionEn: 'Understand or solve something.',
    equivalentEs: 'resolverlo'
  };
  applyLearningContent([episode], {
    schemaVersion: 1,
    season: episode.season,
    episodes: [{
      episodeId: episode.id,
      translations: [],
      notApplicableBlockIds: [],
      vocabularyCoverageReview: reviewRecords(episode, [entry, { ...entry, id: `${episode.id}-v02` }]),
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
      vocabularyCoverageReview: reviewRecords(episode, [{
        id: `${episode.id}-v01`, categories: ['advanced vocabulary']
      }]),
      vocabulary: [{
        id: `${episode.id}-v01`,
        sourceBlockId: block.id,
        expression: 'know',
        categories: ['advanced vocabulary'],
        definitionEn: 'A test term.',
        equivalentEs: 'saber'
      }]
    }]
  };
  applyLearningContent([episode], sidecar);
  assert.ok(validateEpisodes([episode]).some((error) =>
    error.includes('Vocabulary expression does not occur')
  ));
});

test('canonical expressions retain an exact cited source form', () => {
  const episode = episodeFromTranscript(
    's01e02-example.md',
    '# Season 01 Episode 02: Example\n\n**Sheldon:** He figured it out.\n'
  );
  const entry = {
    id: `${episode.id}-v01`,
    sourceBlockId: episode.blocks[0].id,
    expression: 'figure it out',
    sourceForm: 'figured it out',
    categories: ['phrasal verb'],
    definitionEn: 'Understand or solve something through thought.',
    equivalentEs: 'resolverlo'
  };
  applyLearningContent([episode], {
    schemaVersion: 1,
    season: episode.season,
    episodes: [{
      episodeId: episode.id,
      translations: [],
      notApplicableBlockIds: [],
      vocabulary: [entry],
      vocabularyCoverageReview: reviewRecords(episode, [entry])
    }]
  });
  assert.deepEqual(validateEpisodes([episode]), []);
});

test('browser package validation accepts an inflected source form for its canonical expression', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const validatorStart = html.indexOf('function hasVocabularyExpression');
  const validatorEnd = html.indexOf('async function validateSeasonIntegrity', validatorStart);
  assert.notEqual(validatorStart, -1);
  assert.notEqual(validatorEnd, -1);

  const episode = {
    id: 's01e01',
    season: 1,
    episodeNumber: 1,
    title: 'Pilot',
    blocks: [{
      id: 's01e01-b00001',
      sequence: 1,
      type: 'dialogue',
      speaker: 'Sheldon',
      text: 'She fell in love.'
    }],
    vocabulary: [{
      id: 's01e01-v01',
      sourceBlockId: 's01e01-b00001',
      expression: 'fall in love',
      sourceForm: 'fell in love',
      categories: ['idiom'],
      definitionEn: 'To begin to love someone.',
      equivalentEs: 'enamorarse'
    }]
  };
  const data = {
    schemaVersion: 3,
    contentVersion: 3,
    season: 1,
    episodes: [episode]
  };
  const context = {
    LEGACY_CONTENT_VERSION: 2,
    CURRENT_CONTENT_VERSION: 3,
    manifest: {
      seasons: [{
        season: 1,
        episodeCount: 1,
        episodes: [{
          id: episode.id,
          episodeNumber: episode.episodeNumber,
          title: episode.title,
          blockCount: episode.blocks.length,
          dialogueBlockCount: 1,
          vocabularyCount: episode.vocabulary.length
        }]
      }]
    }
  };
  const browserValidators = html.slice(validatorStart, validatorEnd);
  vm.runInNewContext(
    `${browserValidators}\nthis.validateSeasonPackage = validateSeasonPackage;`,
    context
  );

  assert.doesNotThrow(() => context.validateSeasonPackage(data, 1));
});

test('a shorter phrasal-verb entry cannot stand in for a distinct longer expression', () => {
  const episode = episodeFromTranscript(
    's01e02-example.md',
    '# Season 01 Episode 02: Example\n\n**Sheldon:** He made up for the mistake.\n'
  );
  const entry = {
    id: `${episode.id}-v01`,
    sourceBlockId: episode.blocks[0].id,
    expression: 'make up',
    sourceForm: 'made up',
    categories: ['phrasal verb'],
    definitionEn: 'Invent a story or excuse.',
    equivalentEs: 'inventar'
  };
  applyLearningContent([episode], {
    schemaVersion: 1,
    season: episode.season,
    episodes: [{
      episodeId: episode.id,
      translations: [],
      notApplicableBlockIds: [],
      vocabulary: [entry],
      vocabularyCoverageReview: reviewRecords(episode, [entry])
    }]
  });
  assert.ok(validateEpisodes([episode]).some((error) =>
    error.includes('shorter subphrase of a distinct expression')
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
          block.text.toLocaleLowerCase().includes(
            (entry.sourceForm || entry.expression).toLocaleLowerCase()
          )
        ), `${entry.id} does not link to the package transcript block`);
        assert.equal(Object.hasOwn(entry, 'reviewStatus'), false);
        if (entry.categories.includes('phrasal verb') || entry.categories.includes('idiom')) {
          assert.ok(entry.equivalentEs || entry.explanationEs);
        }
      }
    }
  }
});

