import * as cdk from 'aws-cdk-lib';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';

export class PipelineStateMachine extends Construct {
  public readonly stateMachine: sfn.StateMachine;

  constructor(scope: Construct, id: string) {
    super(scope, id);

    const logGroup = new logs.LogGroup(this, 'StateMachineLogs', {
      logGroupName: '/aws/states/microsite-agent-pipeline',
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    const inputCollection = new sfn.Pass(this, 'InputCollection', {
      comment: 'Phase 1 stub — replaced in Phase 4',
    });

    const parallelIntelligence = new sfn.Pass(this, 'ParallelIntelligence', {
      comment: 'Phase 1 stub — 2a AccountPlanAnalysis + 2b WebResearch run in parallel',
    });

    const companyReport = new sfn.Pass(this, 'CompanyReport', {
      comment: 'Phase 1 stub — consolidates intelligence into company report',
    });

    const assetResolution = new sfn.Pass(this, 'AssetResolution', {
      comment: 'Phase 1 stub — 6 parallel branches (team, hero, quotes, case studies, logo)',
    });

    const copyGeneration = new sfn.Pass(this, 'CopyGeneration', {
      comment: 'Phase 1 stub — sequential 9-section copy generation',
    });

    const imageSelection = new sfn.Pass(this, 'ImageSelection', {
      comment: 'Phase 1 stub — coordinated single-pass image picker',
    });

    const jsonAssembly = new sfn.Pass(this, 'JSONAssembly', {
      comment: 'Phase 1 stub — assemble payload, call build API, return staging URL',
    });

    const done = new sfn.Pass(this, 'Done');

    const definition = inputCollection
      .next(parallelIntelligence)
      .next(companyReport)
      .next(assetResolution)
      .next(copyGeneration)
      .next(imageSelection)
      .next(jsonAssembly)
      .next(done);

    // STANDARD (not EXPRESS) because:
    //   - EXPRESS has a hard 5-minute maximum execution duration
    //   - The full pipeline can exceed 5 minutes — STANDARD has no overall time limit
    //   - STANDARD supports waitForTaskToken (needed for human-in-the-loop exec sponsor step)
    this.stateMachine = new sfn.StateMachine(this, 'Pipeline', {
      stateMachineName: 'microsite-agent-pipeline',
      definitionBody: sfn.DefinitionBody.fromChainable(definition),
      stateMachineType: sfn.StateMachineType.STANDARD,
      timeout: cdk.Duration.hours(1),
      logs: {
        destination: logGroup,
        level: sfn.LogLevel.ALL,
        includeExecutionData: true,
      },
      tracingEnabled: true,
    });
  }
}
