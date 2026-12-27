import { describe, expect, it } from 'vitest';
import { bucketForRuns, scorePredictionBucket } from '../../server/cricket/engine.js';

describe('Over prediction buckets & scoring', () => {
  it('maps over run totals to correct buckets', () => {
    expect(bucketForRuns(0)).toBe('0-5');
    expect(bucketForRuns(5)).toBe('0-5');
    expect(bucketForRuns(6)).toBe('6-10');
    expect(bucketForRuns(10)).toBe('6-10');
    expect(bucketForRuns(11)).toBe('11+');
    expect(bucketForRuns(24)).toBe('11+');
  });

  it('awards 10 for exact bucket, 3 for adjacent bucket, 0 for far miss', () => {
    expect(scorePredictionBucket('0-5', 4)).toEqual({ points: 10, outcome: 'exact', actualBucket: '0-5' });
    expect(scorePredictionBucket('6-10', 4)).toEqual({ points: 3, outcome: 'close', actualBucket: '0-5' });
    expect(scorePredictionBucket('11+', 4)).toEqual({ points: 0, outcome: 'miss', actualBucket: '0-5' });

    expect(scorePredictionBucket('0-5', 8)).toEqual({ points: 3, outcome: 'close', actualBucket: '6-10' });
    expect(scorePredictionBucket('6-10', 8)).toEqual({ points: 10, outcome: 'exact', actualBucket: '6-10' });
    expect(scorePredictionBucket('11+', 8)).toEqual({ points: 3, outcome: 'close', actualBucket: '6-10' });

    expect(scorePredictionBucket('0-5', 14)).toEqual({ points: 0, outcome: 'miss', actualBucket: '11+' });
    expect(scorePredictionBucket('6-10', 14)).toEqual({ points: 3, outcome: 'close', actualBucket: '11+' });
    expect(scorePredictionBucket('11+', 14)).toEqual({ points: 10, outcome: 'exact', actualBucket: '11+' });
  });
});
