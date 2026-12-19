declare global {
  namespace Express {
    interface Request {
      auth?: {
        userId: string;
        accessToken: string;
      };
      agent?: {
        deviceId: string;
      };
    }
  }
}

export {};
