import { JwtSignOptions, JwtVerifyOptions } from '@nestjs/jwt';

/** Every token is pinned to one algorithm, issuer and audience. */
export const JWT_ISSUER = 'misk-api';
export const JWT_AUDIENCE = 'misk-clients';
export const JWT_ALGORITHM = 'HS256' as const;

export const jwtSignDefaults: Pick<JwtSignOptions, 'algorithm' | 'issuer' | 'audience'> = {
  algorithm: JWT_ALGORITHM,
  issuer: JWT_ISSUER,
  audience: JWT_AUDIENCE,
};

export const jwtVerifyDefaults: Pick<JwtVerifyOptions, 'algorithms' | 'issuer' | 'audience'> = {
  algorithms: [JWT_ALGORITHM],
  issuer: JWT_ISSUER,
  audience: JWT_AUDIENCE,
};
