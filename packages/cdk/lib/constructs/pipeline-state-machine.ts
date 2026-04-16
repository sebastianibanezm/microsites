import * as cdk from 'aws-cdk-lib';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as tasks from 'aws-cdk-lib/aws-stepfunctions-tasks';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { Construct } from 'constructs';

export interface PipelineStateMachineProps {
  accountPlanAnalysisLambda: lambda.IFunction;
  webResearchLambda: lambda.IFunction;
  companyReportLambda: lambda.IFunction;
  heroImageLambda: lambda.IFunction;
  executiveQuoteLambda: lambda.IFunction;
  customerQuoteLambda: lambda.IFunction;
  caseStudiesLambda: lambda.IFunction;
  logoCompositingLambda: lambda.IFunction;
  copyGenerationLambda: lambda.IFunction;
  imageSelectionLambda: lambda.IFunction;
  buildTriggerLambda: lambda.IFunction;
  notifyLambda: lambda.IFunction;
  errorNotifyLambda: lambda.IFunction;
  teamResolutionLambda: lambda.IFunction;
}

// Helper to create a dedicated HandleError state so each catch target is a unique node.
function makeErrorHandler(scope: Construct, id: string, fn: lambda.IFunction): tasks.LambdaInvoke {
  return new tasks.LambdaInvoke(scope, id, {
    lambdaFunction: fn,
    payload: sfn.TaskInput.fromObject({
      'error.$': '$.error',
      'cause.$': '$.cause',
      'input.$': '$$.Execution.Input',
    }),
    resultPath: sfn.JsonPath.DISCARD,
  });
}

export class PipelineStateMachine extends Construct {
  public readonly stateMachine: sfn.StateMachine;

  constructor(scope: Construct, id: string, props: PipelineStateMachineProps) {
    super(scope, id);

    const startPipeline = new sfn.Pass(this, 'StartPipeline', {});

    // Intelligence parallel — each branch step gets its own error handler node.
    const accountPlanAnalysis = new tasks.LambdaInvoke(this, 'AccountPlanAnalysis', {
      lambdaFunction: props.accountPlanAnalysisLambda,
      payload: sfn.TaskInput.fromObject({ phase: 'account_plan_analysis', 'input.$': '$' }),
      resultPath: '$.account_plan_result',
    }).addRetry({
      errors: ['Lambda.ServiceException', 'Lambda.AWSLambdaException', 'Lambda.SdkClientException', 'Lambda.TooManyRequestsException'],
      interval: cdk.Duration.seconds(2),
      maxAttempts: 3,
      backoffRate: 2,
    }).addCatch(makeErrorHandler(this, 'HandleErrorAccountPlan', props.errorNotifyLambda), {
      errors: ['States.ALL'],
      resultPath: '$.error',
    });

    const webResearchAndSamsaraGPT = new tasks.LambdaInvoke(this, 'WebResearchAndSamsaraGPT', {
      lambdaFunction: props.webResearchLambda,
      payload: sfn.TaskInput.fromObject({ phase: 'web_research_and_samsaragpt', 'input.$': '$' }),
      resultPath: '$.web_research_result',
    }).addRetry({
      errors: ['Lambda.ServiceException', 'Lambda.AWSLambdaException', 'Lambda.SdkClientException', 'Lambda.TooManyRequestsException'],
      interval: cdk.Duration.seconds(2),
      maxAttempts: 3,
      backoffRate: 2,
    }).addCatch(makeErrorHandler(this, 'HandleErrorWebResearch', props.errorNotifyLambda), {
      errors: ['States.ALL'],
      resultPath: '$.error',
    });

    const intelligenceParallel = new sfn.Parallel(this, 'IntelligencePipeline', {
      resultPath: '$.intelligence_results',
    })
      .branch(accountPlanAnalysis)
      .branch(webResearchAndSamsaraGPT)
      .addCatch(makeErrorHandler(this, 'HandleErrorIntelligenceParallel', props.errorNotifyLambda), {
        errors: ['States.ALL'],
        resultPath: '$.error',
      });

    const companyReport = new tasks.LambdaInvoke(this, 'CompanyReport', {
      lambdaFunction: props.companyReportLambda,
      payload: sfn.TaskInput.fromObject({ phase: 'company_report', 'input.$': '$' }),
      resultPath: '$.company_report',
    }).addRetry({
      errors: ['Lambda.ServiceException', 'Lambda.AWSLambdaException', 'Lambda.SdkClientException', 'Lambda.TooManyRequestsException'],
      interval: cdk.Duration.seconds(2),
      maxAttempts: 3,
      backoffRate: 2,
    }).addCatch(makeErrorHandler(this, 'HandleErrorCompanyReport', props.errorNotifyLambda), {
      errors: ['States.ALL'],
      resultPath: '$.error',
    });

    // Asset resolution parallel branches — each gets its own error handler node.
    const teamResolution = new tasks.LambdaInvoke(this, 'TeamResolution', {
      lambdaFunction: props.teamResolutionLambda,
      integrationPattern: sfn.IntegrationPattern.WAIT_FOR_TASK_TOKEN,
      payload: sfn.TaskInput.fromObject({
        'job_id.$': '$.job_id',
        'slack_user_id.$': '$.slack_user_id',
        'slack_channel_id.$': '$.slack_channel_id',
        taskToken: sfn.JsonPath.taskToken,
      }),
      heartbeat: cdk.Duration.seconds(600),
      resultPath: '$.team_result',
    }).addCatch(makeErrorHandler(this, 'HandleErrorTeamResolution', props.errorNotifyLambda), {
      errors: ['States.ALL'],
      resultPath: '$.error',
    });

    const heroImage = new tasks.LambdaInvoke(this, 'HeroImage', {
      lambdaFunction: props.heroImageLambda,
      payload: sfn.TaskInput.fromObject({
        'job_id.$': '$.job_id',
        'slack_user_id.$': '$.slack_user_id',
        'slack_channel_id.$': '$.slack_channel_id',
      }),
      resultPath: '$.hero_image_result',
    }).addRetry({
      errors: ['Lambda.ServiceException', 'Lambda.AWSLambdaException', 'Lambda.SdkClientException', 'Lambda.TooManyRequestsException'],
      interval: cdk.Duration.seconds(2),
      maxAttempts: 3,
      backoffRate: 2,
    }).addCatch(makeErrorHandler(this, 'HandleErrorHeroImage', props.errorNotifyLambda), {
      errors: ['States.ALL'],
      resultPath: '$.error',
    });

    const execQuote = new tasks.LambdaInvoke(this, 'ExecQuote', {
      lambdaFunction: props.executiveQuoteLambda,
      payload: sfn.TaskInput.fromObject({
        'job_id.$': '$.job_id',
        'slack_user_id.$': '$.slack_user_id',
        'slack_channel_id.$': '$.slack_channel_id',
      }),
      resultPath: '$.exec_quote_result',
    }).addRetry({
      errors: ['Lambda.ServiceException', 'Lambda.AWSLambdaException', 'Lambda.SdkClientException', 'Lambda.TooManyRequestsException'],
      interval: cdk.Duration.seconds(2),
      maxAttempts: 3,
      backoffRate: 2,
    }).addCatch(makeErrorHandler(this, 'HandleErrorExecQuote', props.errorNotifyLambda), {
      errors: ['States.ALL'],
      resultPath: '$.error',
    });

    const customerQuote = new tasks.LambdaInvoke(this, 'CustomerQuote', {
      lambdaFunction: props.customerQuoteLambda,
      payload: sfn.TaskInput.fromObject({
        'job_id.$': '$.job_id',
        'slack_user_id.$': '$.slack_user_id',
        'slack_channel_id.$': '$.slack_channel_id',
      }),
      resultPath: '$.customer_quote_result',
    }).addRetry({
      errors: ['Lambda.ServiceException', 'Lambda.AWSLambdaException', 'Lambda.SdkClientException', 'Lambda.TooManyRequestsException'],
      interval: cdk.Duration.seconds(2),
      maxAttempts: 3,
      backoffRate: 2,
    }).addCatch(makeErrorHandler(this, 'HandleErrorCustomerQuote', props.errorNotifyLambda), {
      errors: ['States.ALL'],
      resultPath: '$.error',
    });

    const caseStudies = new tasks.LambdaInvoke(this, 'CaseStudies', {
      lambdaFunction: props.caseStudiesLambda,
      payload: sfn.TaskInput.fromObject({
        'job_id.$': '$.job_id',
        'slack_user_id.$': '$.slack_user_id',
        'slack_channel_id.$': '$.slack_channel_id',
      }),
      resultPath: '$.case_studies_result',
    }).addRetry({
      errors: ['Lambda.ServiceException', 'Lambda.AWSLambdaException', 'Lambda.SdkClientException', 'Lambda.TooManyRequestsException'],
      interval: cdk.Duration.seconds(2),
      maxAttempts: 3,
      backoffRate: 2,
    }).addCatch(makeErrorHandler(this, 'HandleErrorCaseStudies', props.errorNotifyLambda), {
      errors: ['States.ALL'],
      resultPath: '$.error',
    });

    const logoCompositing = new tasks.LambdaInvoke(this, 'LogoCompositing', {
      lambdaFunction: props.logoCompositingLambda,
      payload: sfn.TaskInput.fromObject({
        'job_id.$': '$.job_id',
        'slack_user_id.$': '$.slack_user_id',
        'slack_channel_id.$': '$.slack_channel_id',
      }),
      resultPath: '$.logo_result',
    }).addRetry({
      errors: ['Lambda.ServiceException', 'Lambda.AWSLambdaException', 'Lambda.SdkClientException', 'Lambda.TooManyRequestsException'],
      interval: cdk.Duration.seconds(2),
      maxAttempts: 3,
      backoffRate: 2,
    }).addCatch(makeErrorHandler(this, 'HandleErrorLogoCompositing', props.errorNotifyLambda), {
      errors: ['States.ALL'],
      resultPath: '$.error',
    });

    const assetResolutionParallel = new sfn.Parallel(this, 'AssetResolution', {
      resultPath: '$.asset_results',
    })
      .branch(teamResolution)
      .branch(heroImage)
      .branch(execQuote)
      .branch(customerQuote)
      .branch(caseStudies)
      .branch(logoCompositing)
      .addCatch(makeErrorHandler(this, 'HandleErrorAssetParallel', props.errorNotifyLambda), {
        errors: ['States.ALL'],
        resultPath: '$.error',
      });

    const copyGeneration = new tasks.LambdaInvoke(this, 'CopyGeneration', {
      lambdaFunction: props.copyGenerationLambda,
      payload: sfn.TaskInput.fromObject({ 'input.$': '$' }),
      resultPath: '$.copy_result',
    }).addRetry({
      errors: ['Lambda.ServiceException', 'Lambda.AWSLambdaException', 'Lambda.SdkClientException', 'Lambda.TooManyRequestsException'],
      interval: cdk.Duration.seconds(2),
      maxAttempts: 3,
      backoffRate: 2,
    }).addCatch(makeErrorHandler(this, 'HandleErrorCopyGeneration', props.errorNotifyLambda), {
      errors: ['States.ALL'],
      resultPath: '$.error',
    });

    const imageSelection = new tasks.LambdaInvoke(this, 'ImageSelection', {
      lambdaFunction: props.imageSelectionLambda,
      payload: sfn.TaskInput.fromObject({ 'input.$': '$' }),
      resultPath: '$.image_selection_result',
    }).addRetry({
      errors: ['Lambda.ServiceException', 'Lambda.AWSLambdaException', 'Lambda.SdkClientException', 'Lambda.TooManyRequestsException'],
      interval: cdk.Duration.seconds(2),
      maxAttempts: 3,
      backoffRate: 2,
    }).addCatch(makeErrorHandler(this, 'HandleErrorImageSelection', props.errorNotifyLambda), {
      errors: ['States.ALL'],
      resultPath: '$.error',
    });

    const jsonAssembly = new tasks.LambdaInvoke(this, 'JSONAssembly', {
      lambdaFunction: props.buildTriggerLambda,
      payload: sfn.TaskInput.fromObject({ 'input.$': '$' }),
      resultPath: '$.build_result',
    }).addRetry({
      errors: ['Lambda.ServiceException', 'Lambda.AWSLambdaException', 'Lambda.SdkClientException', 'Lambda.TooManyRequestsException'],
      interval: cdk.Duration.seconds(2),
      maxAttempts: 3,
      backoffRate: 2,
    }).addCatch(makeErrorHandler(this, 'HandleErrorJSONAssembly', props.errorNotifyLambda), {
      errors: ['States.ALL'],
      resultPath: '$.error',
    });

    const notifyUser = new tasks.LambdaInvoke(this, 'NotifyUser', {
      lambdaFunction: props.notifyLambda,
      payload: sfn.TaskInput.fromObject({
        'staging_url.$': '$.build_result.Payload.staging_url',
        'input.$': '$$.Execution.Input',
      }),
      resultPath: sfn.JsonPath.DISCARD,
    });

    const definition = startPipeline
      .next(intelligenceParallel)
      .next(companyReport)
      .next(assetResolutionParallel)
      .next(copyGeneration)
      .next(imageSelection)
      .next(jsonAssembly)
      .next(notifyUser);

    this.stateMachine = new sfn.StateMachine(this, 'PipelineStateMachine', {
      definitionBody: sfn.DefinitionBody.fromChainable(definition),
      stateMachineType: sfn.StateMachineType.STANDARD,
      timeout: cdk.Duration.hours(2),
      tracingEnabled: true,
      logs: {
        level: sfn.LogLevel.ALL,
        includeExecutionData: true,
        destination: new cdk.aws_logs.LogGroup(this, 'SFNLogGroup', {
          logGroupName: '/microsite-agent/pipeline',
          retention: cdk.aws_logs.RetentionDays.TWO_WEEKS,
          removalPolicy: cdk.RemovalPolicy.DESTROY,
        }),
      },
    });
  }
}
