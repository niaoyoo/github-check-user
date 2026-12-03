import fs from "node:fs";
import axios from "axios";
import chalk from "chalk";

const RANGE_STRING = "abcdefghijklmnopqrstuvwxyz";
const RANGE_NUM = "0123456789";
/** 单个平台请求允许等待的最长毫秒数。 */
const REQUEST_TIMEOUT_MS = 10_000;

/** 支持检测的平台注册状态。 */
type Platform = "GitHub" | "npm";

/** 平台名称及其查询地址配置。 */
interface PlatformConfig {
  platform: Platform;
  baseUrl: string;
}

/** 单个平台的名称检测结果。 */
interface PlatformCheckResult {
  platform: Platform;
  status?: number;
  isRegistered?: boolean;
  errorMessage?: string;
}

const PLATFORM_CONFIGS: PlatformConfig[] = [
  { platform: "GitHub", baseUrl: "https://github.com/" },
  { platform: "npm", baseUrl: "https://registry.npmjs.org/" },
];

class CheckUser {
  wantUserNameLength: number;
  rangeString: string;
  endString: string;
  checkedSet: Set<string>;
  totalSize: number;

  /**
   * 创建名称检测器。
   * @param len 随机名称主体的长度。
   * @param hasNum 名称主体是否允许包含数字。
   * @param endString 固定追加到名称末尾的字符串。
   * @returns CheckUser 实例，用于执行 GitHub 与 npm 名称检测。
   */
  constructor(len: number, hasNum: boolean = true, endString: string = "") {
    if (!Number.isInteger(len) || len <= 0) {
      throw new Error("用户名长度必须是正整数");
    }

    this.wantUserNameLength = len;
    this.rangeString = hasNum ? RANGE_STRING + RANGE_NUM : RANGE_STRING;
    this.endString = endString;
    this.checkedSet = new Set<string>();
    this.totalSize = this.rangeString.length ** len;
  }

  /**
   * 逐个生成未检测过的名称，并执行双平台检测。
   * @returns Promise<void>，所有可能的名称检测完成后结束。
   */
  async run(): Promise<void> {
    while (this.checkedSet.size < this.totalSize) {
      const username = this.generateRandomUsername();

      if (this.checkedSet.has(username)) {
        continue;
      }

      this.checkedSet.add(username);
      await this.checkUsername(username);
    }

    console.log(chalk.bgCyan("所有可能的用户名都已检查"));
  }

  /**
   * 将单个平台的检测结果追加到结果文件。
   * @param username 本次检测的候选名称。
   * @param result 平台检测结果，包含状态码和注册状态。
   * @returns Promise<void>，结果成功写入后结束。
   */
  async writeToFile(
    username: string,
    result: PlatformCheckResult
  ): Promise<void> {
    const registrationText =
      result.isRegistered === undefined
        ? "检测失败"
        : result.isRegistered
          ? "已注册"
          : "未注册";
    const statusText = result.status ?? "无";
    const errorText = result.errorMessage
      ? ` - 错误信息 "${result.errorMessage}"`
      : "";
    const output = `${username} - ${result.platform} - ${registrationText} - 状态码 "${statusText}"${errorText}\n`;

    try {
      await fs.promises.appendFile("results.txt", output);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(chalk.red(`写入文件时出错: ${message}`));
    }
  }

  /**
   * 请求单个平台并将 HTTP 状态转换为明确的注册状态。
   * @param username 本次检测的候选名称。
   * @param config 平台名称及查询地址配置。
   * @returns Promise<PlatformCheckResult>，200 为已注册、404 为未注册，其他情况为检测失败。
   */
  async checkPlatform(
    username: string,
    config: PlatformConfig
  ): Promise<PlatformCheckResult> {
    try {
      const response = await axios.head(
        `${config.baseUrl}${encodeURIComponent(username)}`,
        {
          timeout: REQUEST_TIMEOUT_MS,
          validateStatus: () => true,
        }
      );

      if (response.status === 200 || response.status === 404) {
        return {
          platform: config.platform,
          status: response.status,
          isRegistered: response.status === 200,
        };
      }

      return {
        platform: config.platform,
        status: response.status,
        errorMessage: `收到非预期状态码 ${response.status}`,
      };
    } catch (error: unknown) {
      const errorMessage = axios.isAxiosError(error)
        ? error.message
        : error instanceof Error
          ? error.message
          : String(error);

      return {
        platform: config.platform,
        errorMessage,
      };
    }
  }

  /**
   * 并发检查同一名称在 GitHub 与 npm 的注册状态并输出结果。
   * @param username 本次检测的候选名称。
   * @returns Promise<void>，两个平台的结果均处理完成后结束。
   */
  async checkUsername(username: string): Promise<void> {
    const results = await Promise.all(
      PLATFORM_CONFIGS.map((config) => this.checkPlatform(username, config))
    );

    for (const result of results) {
      if (result.isRegistered !== undefined) {
        const message = `名称 "${username}" - ${result.platform} - ${
          result.isRegistered ? "已注册" : "未注册"
        } - 状态码 "${result.status}"`;

        console.log(
          result.isRegistered
            ? chalk.redBright(message)
            : chalk.cyanBright(message)
        );
      } else {
        console.error(
          chalk.red(
            `名称 "${username}" - ${result.platform} - 检测失败${
              result.status ? ` - 状态码 "${result.status}"` : ""
            }: ${result.errorMessage}`
          )
        );
      }

      await this.writeToFile(username, result);
    }

    await new Promise<void>((resolve) =>
      setTimeout(resolve, Math.random() * 1000 + 500)
    );
  }

  /**
   * 生成一个带固定后缀的随机候选名称。
   * @returns string，尚未去重的候选名称。
   */
  generateRandomUsername(): string {
    let username = "";

    for (let index = 0; index < this.wantUserNameLength; index += 1) {
      username +=
        this.rangeString[Math.floor(Math.random() * this.rangeString.length)];
    }

    return username + this.endString;
  }
}

export default CheckUser;
